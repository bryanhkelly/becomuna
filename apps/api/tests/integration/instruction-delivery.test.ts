import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import {
  becomunaError,
  createBecomunaClient,
  connectClassroomDevice,
  loadClassroomConnect,
} from '../../../../packages/sdk/src/index.js';
import {
  adminPsql,
  adminRead,
  disposableRun,
  listen,
  startDisposableApi,
} from './support/disposable-api.js';
import { expectOk, grantAndAcceptRoles } from './support/builders.js';
import { authorizePickup, prepareDelivery } from './support/delivery.js';
import { createR2Storage } from '../../src/modules/files/storage.js';

const DATABASE = 'becomuna_test_ws03_http';

const IDS = {
  organization: 'f1000000-0000-4000-8000-000000000001',
  operation: 'f1000000-0000-4000-8000-000000000006',
  site: 'f1000000-0000-4000-8000-000000000004',
  deployment: 'f1000000-0000-4000-8000-000000000010',
  calendar: 'f1000000-0000-4000-8000-000000000040',
  learner: 'f1000000-0000-4000-8000-000000000020',
  teacher: 'f1000000-0000-4000-8000-000000000021',
  collector: 'f1000000-0000-4000-8000-000000000022',
  secondOffice: 'f1000000-0000-4000-8000-000000000025',
  facilitator: 'f1000000-0000-4000-8000-000000000026',
  outsider: 'f1000000-0000-4000-8000-000000000027',
  enrollment: 'f1000000-0000-4000-8000-000000000033',
} as const;

const PEOPLE = {
  office: { subject: 'staff-a', personId: IDS.facilitator },
  secondOffice: { subject: 'finance-a', personId: IDS.secondOffice },
  teacher: { subject: 'teacher-a', personId: IDS.teacher },
  guardian: { subject: 'guardian-a', personId: IDS.collector },
  learnerId: IDS.learner,
};
const PLACE = {
  organizationId: IDS.organization,
  operationId: IDS.operation,
  siteId: IDS.site,
  deploymentId: IDS.deployment,
  people: PEOPLE,
};
/** Long enough to schedule, book and staff a session before it starts. */
const LEAD = 8_000;
const starts = (startsAt: string) =>
  delay(Math.max(0, Date.parse(startsAt) + 250 - Date.now()));

void test(
  'WS-03 instruction, scheduling and facilitation through the generated SDK',
  disposableRun,
  async () => {
    // Controlled private-storage provider for the classroom video upload.
    const classroomVideoBytes = Buffer.alloc(128);
    // The API reads captions itself, so the provider answers for them.
    const captionBytes = Buffer.from(
      'WEBVTT\n\n00:00.000 --> 00:02.000\nWelcome to class.\n',
    );
    const provider = createServer((_request, response) => {
      response.writeHead(200, {
        'Content-Length': String(captionBytes.length),
        'Content-Type': 'text/vtt',
      });
      response.end(captionBytes);
    });
    const captionUrl = `http://127.0.0.1:${await listen(provider)}/captions`;
    let held = { bytes: classroomVideoBytes, contentType: 'video/mp4' };
    const videoStorage = createR2Storage(
      {
        accountId: 'a'.repeat(32),
        bucket: 'test-private',
        accessKeyId: 'test-key',
        secretAccessKey: 'test-secret',
        namespace: 'isolated-test',
      },
      () =>
        Promise.resolve(
          new Response(new Uint8Array(held.bytes), {
            headers: {
              'Content-Length': String(held.bytes.length),
              'Content-Type': held.contentType,
            },
          }),
        ),
    );
    const fileStorage = {
      ...videoStorage,
      createDownload: (
        ...[object, seconds]: Parameters<typeof videoStorage.createDownload>
      ) =>
        object.contentType === 'text/vtt'
          ? captionUrl
          : videoStorage.createDownload(object, seconds),
    };
    const api = await startDisposableApi({
      database: DATABASE,
      poolMax: 3,
      app: {
        fileStorage,
        fileScanner: {
          scan: (object) =>
            Promise.resolve({
              provider: 'fixture-scanner',
              reference: 'fixture-classroom-video-receipt',
              sha256: object.sha256,
              verdict: 'clean',
            }),
        },
      },
    });
    const { client } = api;
    const credentials = api.credentials;
    const signIn = async (subject: string, workspace = false) => {
      await api.signIn(subject);
      api.selectOrganization(workspace ? IDS.organization : undefined);
    };
    const sdkOptions = {
      baseUrl: api.baseUrl,
      accessToken: api.credentials.accessToken,
    };

    try {
      const occurrenceId = 'f3000000-0000-4000-8000-000000000001';
      const eventId = 'f3000000-0000-4000-8000-000000000002';
      const reservationId = 'f3000000-0000-4000-8000-000000000003';
      const blockId = 'f3000000-0000-4000-8000-000000000004';
      const primaryId = 'f3000000-0000-4000-8000-000000000005';
      const backupId = 'f3000000-0000-4000-8000-000000000006';
      const runId = 'f3000000-0000-4000-8000-000000000007';
      const releaseId = 'f3000000-0000-4000-8000-000000000008';
      const ready = await prepareDelivery(api, PLACE);
      const pickup = await authorizePickup(api, PLACE);

      await signIn('staff-a', true);
      const staffing = await client.POST(
        '/api/v1/classes/{classId}/staff-assignments',
        {
          params: { path: { classId: ready.lab.classId } },
          body: {
            personId: IDS.facilitator,
            assignmentId: 'f3000000-0000-4000-8000-000000000009',
            role: 'facilitator',
            validFrom: new Date(Date.now() - 3600_000).toISOString(),
          },
        },
      );
      assert.equal(
        staffing.response.status,
        200,
        JSON.stringify(staffing.error),
      );
      const classroomVideoDigest = createHash('sha256')
        .update(classroomVideoBytes)
        .digest('hex');
      const upload = await client.POST('/api/v1/files/uploads', {
        body: {
          operationId: IDS.operation,
          contentType: 'video/mp4',
          size: classroomVideoBytes.length,
          sha256: classroomVideoDigest,
          idempotencyKey: 'ws03-classroom-video-upload',
        },
      });
      assert.equal(upload.response.status, 200, JSON.stringify(upload.error));
      if (!upload.data?.uploadId) throw new Error('upload missing');
      const uploadId = upload.data.uploadId;
      const uploadPath = { path: { operationId: IDS.operation, uploadId } };
      assert.equal(
        (
          await client.POST(
            '/api/v1/operations/{operationId}/files/uploads/{uploadId}/complete',
            { params: uploadPath },
          )
        ).response.status,
        200,
      );
      const activated = await client.POST(
        '/api/v1/operations/{operationId}/files/uploads/{uploadId}/activate',
        { params: uploadPath },
      );
      assert.equal(activated.response.status, 200);
      if (!activated.data?.assetId) throw new Error('asset missing');
      const classroomVideoAssetId = activated.data.assetId;
      assert.equal(
        (
          await client.POST('/api/v1/curriculum/rights', {
            body: {
              operationId: IDS.operation,
              assetId: classroomVideoAssetId,
              idempotencyKey: 'ws03-classroom-video-rights',
            },
          })
        ).response.status,
        200,
      );
      held = { bytes: captionBytes, contentType: 'text/vtt' };
      const captionUpload = await client.POST('/api/v1/files/uploads', {
        body: {
          operationId: IDS.operation,
          contentType: 'text/vtt',
          size: captionBytes.length,
          sha256: createHash('sha256').update(captionBytes).digest('hex'),
          idempotencyKey: 'ws03-classroom-captions-upload',
        },
      });
      const captionId = captionUpload.data?.uploadId ?? '';
      for (const step of ['complete', 'activate'] as const) {
        const stepped = await client.POST(
          `/api/v1/operations/{operationId}/files/uploads/{uploadId}/${step}`,
          {
            params: {
              path: { operationId: IDS.operation, uploadId: captionId },
            },
          },
        );
        assert.equal(
          stepped.response.status,
          200,
          JSON.stringify(stepped.error),
        );
      }
      held = { bytes: classroomVideoBytes, contentType: 'video/mp4' };
      const captionRights = await client.POST('/api/v1/curriculum/rights', {
        body: {
          operationId: IDS.operation,
          assetId: captionId,
          idempotencyKey: 'ws03-classroom-captions-rights',
        },
      });
      assert.equal(captionRights.response.status, 200);
      const draft = await client.POST('/api/v1/curriculum/drafts', {
        body: {
          operationId: IDS.operation,
          title: 'WS-03 classroom playback',
          code: 'WS03-PLAYBACK',
          revision: 1,
          units: [
            {
              title: 'Instruction',
              lessons: [
                {
                  title: 'Video',
                  activities: [
                    {
                      title: 'Facilitated instructional video',
                      kind: 'video',
                      assetId: classroomVideoAssetId,
                    },
                    {
                      title: 'Captions',
                      kind: 'other',
                      assetId: captionId,
                    },
                  ],
                },
              ],
            },
          ],
          idempotencyKey: 'ws03-classroom-video-draft',
        },
      });
      assert.equal(draft.response.status, 200);
      if (!draft.data?.courseVersionId)
        throw new Error('course version missing');
      const courseVersionId = draft.data.courseVersionId;
      assert.equal(
        (
          await client.POST('/api/v1/curriculum/reviews', {
            body: {
              operationId: IDS.operation,
              courseVersionId,
              decision: 'approved',
              idempotencyKey: 'ws03-classroom-video-review',
            },
          })
        ).response.status,
        200,
      );
      assert.equal(
        (
          await client.POST('/api/v1/curriculum/publications', {
            body: {
              operationId: IDS.operation,
              courseVersionId,
              idempotencyKey: 'ws03-classroom-video-publish',
            },
          })
        ).response.status,
        200,
      );
      assert.equal(
        (
          await client.POST('/api/v1/classes/{classId}/curriculum-adoptions', {
            params: { path: { classId: ready.lab.classId } },
            body: {
              courseVersionId,
              idempotencyKey: 'ws03-classroom-video-adopt',
            },
          })
        ).response.status,
        200,
      );
      const start = new Date(Date.now() + LEAD).toISOString();
      const end = new Date(Date.now() + 60 * 60_000).toISOString();
      const scheduled = await client.POST(
        '/api/v1/classes/{classId}/sessions',
        {
          params: { path: { classId: ready.lab.classId } },
          body: {
            occurrenceId,
            eventId,
            calendarId: IDS.calendar,
            title: 'Facilitated SDK journey',
            startsAt: start,
            endsAt: end,
          },
        },
      );
      assert.equal(scheduled.response.status, 200);
      const emptyPlan = await client.GET(
        '/api/v1/class-sessions/{occurrenceId}/activity-plan',
        { params: { path: { occurrenceId } } },
      );
      assert.equal(emptyPlan.response.status, 200);
      assert.equal(emptyPlan.data?.items.length, 0);
      const rehearsalBeforePlan = await client.GET(
        '/api/v1/class-sessions/{occurrenceId}/rehearsal/media',
        { params: { path: { occurrenceId } } },
      );
      assert.equal(rehearsalBeforePlan.response.status, 200);
      assert.equal(rehearsalBeforePlan.data?.items.length, 0);
      assert.equal(
        (
          await client.POST('/api/v1/classes/{classId}/sessions', {
            params: { path: { classId: ready.lab.classId } },
            body: {
              occurrenceId,
              eventId,
              calendarId: IDS.calendar,
              title: 'Facilitated SDK journey',
              startsAt: start,
              endsAt: end,
            },
          })
        ).response.status,
        200,
      );
      const reserved = await client.POST(
        '/api/v1/class-sessions/{occurrenceId}/room-reservations',
        {
          params: { path: { occurrenceId } },
          body: { spaceId: ready.spaceId, reservationId },
        },
      );
      assert.equal(reserved.response.status, 200);
      const capacity = await client.POST(
        '/api/v1/class-sessions/{occurrenceId}/room-reservations',
        {
          params: { path: { occurrenceId } },
          body: {
            spaceId: ready.fullSpaceId,
            reservationId: 'f3000000-0000-4000-8000-00000000000a',
          },
        },
      );
      assert.equal(capacity.response.status, 409);

      assert.equal(
        (
          await client.POST('/api/v1/supervision-blocks', {
            body: { blockId, eventId, spaceId: ready.spaceId },
          })
        ).response.status,
        200,
      );
      assert.equal(
        (
          await client.POST(
            '/api/v1/supervision-blocks/{blockId}/staff-assignments',
            {
              params: { path: { blockId } },
              body: {
                assignmentId: ready.teacherPlacementId,
                personId: IDS.teacher,
                supervisionStaffId: primaryId,
                role: 'primary',
              },
            },
          )
        ).response.status,
        200,
      );
      assert.equal(
        (
          await client.POST(
            '/api/v1/supervision-blocks/{blockId}/staff-assignments',
            {
              params: { path: { blockId } },
              body: {
                assignmentId: ready.officePlacementId,
                personId: IDS.facilitator,
                supervisionStaffId: backupId,
                role: 'backup',
              },
            },
          )
        ).response.status,
        200,
      );
      await signIn('teacher-a', true);
      await starts(start);
      assert.equal(
        (
          await client.POST(
            '/api/v1/supervision-assignments/{supervisionStaffId}/duty',
            {
              params: { path: { supervisionStaffId: primaryId } },
              body: {
                eventId: 'f3000000-0000-4000-8000-00000000000b',
                requestId: 'f3000000-0000-4000-8000-00000000000c',
                action: 'check_in',
              },
            },
          )
        ).response.status,
        200,
      );
      const supervisionRead = await client.GET(
        '/api/v1/class-sessions/{occurrenceId}/supervision',
        { params: { path: { occurrenceId } } },
      );
      assert.equal(supervisionRead.response.status, 200);
      assert.equal(supervisionRead.data?.supervisionRequired, true);
      assert.equal(supervisionRead.data?.blockId, blockId);
      // Checked-in staff still cannot open a session without an activity plan.
      assert.equal(
        (
          await client.POST('/api/v1/class-sessions/{occurrenceId}/open', {
            params: { path: { occurrenceId } },
            body: { runId: 'f3000000-0000-4000-8000-000000000028' },
          })
        ).response.status,
        422,
      );
      // A learner in the session cannot plan it.
      await signIn('learner-a');
      const learnerPlan = await client.POST(
        '/api/v1/class-sessions/{occurrenceId}/activity-plan/sync',
        { params: { path: { occurrenceId } } },
      );
      assert.equal(learnerPlan.response.status, 404);
      await signIn('teacher-a', true);
      const planned = await client.POST(
        '/api/v1/class-sessions/{occurrenceId}/activity-plan/sync',
        { params: { path: { occurrenceId } } },
      );
      assert.equal(planned.response.status, 200, JSON.stringify(planned.error));
      const videoActivity = planned.data?.items.find(
        (item) => item.kind === 'video',
      );
      assert.ok(videoActivity);
      assert.notEqual(videoActivity.activityId, classroomVideoAssetId);
      const rehearsalReady = await client.GET(
        '/api/v1/class-sessions/{occurrenceId}/rehearsal/media',
        { params: { path: { occurrenceId } } },
      );
      assert.equal(rehearsalReady.response.status, 200);
      assert.ok(
        rehearsalReady.data?.items.some(
          (item) => item.assetId === classroomVideoAssetId,
        ),
      );
      // Rehearsal download issues a short-lived private link for planned media
      // only; an asset outside the session's plan is not found.
      const rehearsalDownload = await client.POST(
        '/api/v1/class-sessions/{occurrenceId}/rehearsal/media/{assetId}/download',
        { params: { path: { occurrenceId, assetId: classroomVideoAssetId } } },
      );
      assert.equal(
        rehearsalDownload.response.status,
        200,
        JSON.stringify(rehearsalDownload.error),
      );
      assert.equal(rehearsalDownload.data?.assetId, classroomVideoAssetId);
      assert.equal(rehearsalDownload.data?.expiresInSeconds, 60);
      assert.equal(
        new URL(rehearsalDownload.data?.url ?? '').protocol,
        'https:',
      );
      const unplannedRehearsalDownload = await client.POST(
        '/api/v1/class-sessions/{occurrenceId}/rehearsal/media/{assetId}/download',
        {
          params: {
            path: {
              occurrenceId,
              assetId: 'f3000000-0000-4000-8000-0000000000ee',
            },
          },
        },
      );
      assert.equal(unplannedRehearsalDownload.response.status, 404);
      const explicitPlan = await client.PUT(
        '/api/v1/class-sessions/{occurrenceId}/activity-plan',
        {
          params: { path: { occurrenceId } },
          body: { activityIds: [videoActivity.activityId] },
        },
      );
      assert.equal(explicitPlan.response.status, 200);
      assert.equal(explicitPlan.data?.items.length, 1);
      const planRead = await client.GET(
        '/api/v1/class-sessions/{occurrenceId}/activity-plan',
        { params: { path: { occurrenceId } } },
      );
      assert.equal(planRead.response.status, 200);
      assert.deepEqual(planRead.data?.items, explicitPlan.data?.items);
      assert.equal(
        (
          await client.POST('/api/v1/class-sessions/{occurrenceId}/open', {
            params: { path: { occurrenceId } },
            body: { runId },
          })
        ).response.status,
        200,
      );
      const participants = await client.GET(
        '/api/v1/class-sessions/{occurrenceId}/participants',
        { params: { path: { occurrenceId }, query: { limit: 10 } } },
      );
      assert.equal(participants.response.status, 200);
      assert.equal(participants.data?.items.length, 1);
      const participantId = String(
        (participants.data?.items[0] as { id: string }).id,
      );

      const releaseBody = {
        releaseId,
        eventId: 'f3000000-0000-4000-8000-00000000000d',
        requestId: 'f3000000-0000-4000-8000-00000000000e',
        prompt: {
          title: 'Describe the shared-device policy',
          content: ['Read', { kind: 'reflection', required: true }],
        },
      };
      const release = await client.POST(
        '/api/v1/class-runs/{runId}/activities',
        { params: { path: { runId } }, body: releaseBody },
      );
      assert.equal(release.response.status, 200);
      assert.deepEqual(release.data, { releaseId, runId });
      const releaseReplay = await client.POST(
        '/api/v1/class-runs/{runId}/activities',
        { params: { path: { runId } }, body: releaseBody },
      );
      assert.equal(releaseReplay.response.status, 200);
      assert.deepEqual(releaseReplay.data, release.data);
      const changedRelease = await client.POST(
        '/api/v1/class-runs/{runId}/activities',
        {
          params: { path: { runId } },
          body: { ...releaseBody, prompt: { title: 'Changed prompt' } },
        },
      );
      assert.equal(changedRelease.response.status, 409);
      for (const changed of [
        { eventId: 'f3000000-0000-4000-8000-0000000000d1' },
        { requestId: 'f3000000-0000-4000-8000-0000000000e1' },
      ]) {
        const changedIdentity = await client.POST(
          '/api/v1/class-runs/{runId}/activities',
          { params: { path: { runId } }, body: { ...releaseBody, ...changed } },
        );
        assert.equal(changedIdentity.response.status, 409);
      }
      assert.equal(
        (
          await client.POST(
            '/api/v1/class-runs/{runId}/participants/{participantId}/participation',
            {
              params: { path: { runId, participantId } },
              body: {
                evidenceId: 'f3000000-0000-4000-8000-00000000000f',
                kind: 'observed',
              },
            },
          )
        ).response.status,
        200,
      );
      // The site's devices are the office's to manage.
      await signIn('staff-a', true);
      assert.equal(
        (
          await client.POST('/api/v1/sites/{siteId}/devices', {
            params: { path: { siteId: IDS.site } },
            body: {
              deviceId: 'f3000000-0000-4000-8000-000000000010',
              deviceKey: 'managed-tablet-device-key-0001',
              label: 'WS-03 tablet',
              category: 'tablet',
              managed: true,
            },
          })
        ).response.status,
        200,
      );
      // Site device administration (0133): list, policy revision, and a
      // second device suspended, reactivated and retired.
      const spareDevice = 'f3000000-0000-4000-8000-000000000020';
      assert.equal(
        (
          await client.POST('/api/v1/sites/{siteId}/devices', {
            params: { path: { siteId: IDS.site } },
            body: {
              deviceId: spareDevice,
              deviceKey: 'spare-tablet-device-key-0002',
              label: 'Spare tablet',
              category: 'tablet',
              managed: false,
            },
          })
        ).response.status,
        200,
      );
      const devices = await client.GET('/api/v1/sites/{siteId}/devices', {
        params: { path: { siteId: IDS.site } },
      });
      assert.equal(devices.response.status, 200);
      assert.deepEqual(
        devices.data?.items.map((item) => [item.label, item.state]),
        [
          ['Spare tablet', 'active'],
          ['WS-03 tablet', 'active'],
        ],
      );
      for (const state of ['suspended', 'active', 'retired'] as const) {
        const changed = await client.POST(
          '/api/v1/sites/{siteId}/devices/{deviceId}/state',
          {
            params: { path: { siteId: IDS.site, deviceId: spareDevice } },
            body: { state },
          },
        );
        assert.equal(changed.response.status, 200);
        assert.equal(changed.data?.state, state);
      }
      assert.equal(
        (
          await client.POST('/api/v1/sites/{siteId}/devices/{deviceId}/state', {
            params: { path: { siteId: IDS.site, deviceId: spareDevice } },
            body: { state: 'active' },
          })
        ).response.status,
        422,
      );
      const policy = await client.GET('/api/v1/sites/{siteId}/device-policy', {
        params: { path: { siteId: IDS.site } },
      });
      assert.equal(policy.response.status, 200);
      assert.equal(policy.data?.policy?.revision, 1);
      const policyBody = {
        policyId: 'f3000000-0000-4000-8000-000000000021',
        expectedRevision: 1,
        sharedDeviceRequired: true,
        managedAssessmentsRequired: true,
        idleTimeoutMinutes: 15,
        allowedCategories: ['tablet'],
      };
      const revised = await client.PUT('/api/v1/sites/{siteId}/device-policy', {
        params: { path: { siteId: IDS.site } },
        body: policyBody,
      });
      assert.equal(revised.response.status, 200);
      assert.equal(revised.data?.revision, 2);
      assert.equal(
        (
          await client.PUT('/api/v1/sites/{siteId}/device-policy', {
            params: { path: { siteId: IDS.site } },
            body: {
              ...policyBody,
              policyId: 'f3000000-0000-4000-8000-000000000022',
            },
          })
        ).response.status,
        409,
      );
      assert.equal(
        (
          await client.GET('/api/v1/sites/{siteId}/device-policy', {
            params: { path: { siteId: IDS.site } },
          })
        ).data?.policy?.idleTimeoutMinutes,
        15,
      );
      await signIn('teacher-a', true);
      const token = 'ABCD2345EFGH6789';
      assert.equal(
        (
          await client.POST('/api/v1/class-runs/{runId}/pairing', {
            params: { path: { runId } },
            body: { pairingToken: token, ttlSeconds: 600 },
          })
        ).response.status,
        200,
      );
      // Facilitators select a video (pause at the start) before playing it.
      const classroomSelect = await client.POST(
        '/api/v1/class-runs/{runId}/media-control',
        {
          params: { path: { runId } },
          body: {
            assetId: classroomVideoAssetId,
            command: 'pause',
            positionSeconds: 0,
            eventId: 'f3b00000-0000-4000-8000-000000000013',
            requestId: 'f3b00000-0000-4000-8000-000000000014',
          },
        },
      );
      assert.equal(
        classroomSelect.response.status,
        200,
        JSON.stringify(classroomSelect.error),
      );
      const classroomPlay = await client.POST(
        '/api/v1/class-runs/{runId}/media-control',
        {
          params: { path: { runId } },
          body: {
            assetId: classroomVideoAssetId,
            command: 'play',
            positionSeconds: 0,
            eventId: 'f3b00000-0000-4000-8000-000000000011',
            requestId: 'f3b00000-0000-4000-8000-000000000012',
          },
        },
      );
      assert.equal(
        classroomPlay.response.status,
        200,
        JSON.stringify(classroomPlay.error),
      );
      // A guardian cannot record room presence, even for their own child.
      await signIn('guardian-a');
      const guardianCheckIn = await client.POST(
        '/api/v1/supervision-blocks/{blockId}/presence/check-in',
        {
          params: { path: { blockId } },
          body: {
            enrollmentId: IDS.enrollment,
            presenceId: 'f3000000-0000-4000-8000-000000000031',
          },
        },
      );
      assert.equal(guardianCheckIn.response.status, 404);
      assert.equal(
        adminRead(
          DATABASE,
          `SELECT count(*) FROM physical_presence
           WHERE id='f3000000-0000-4000-8000-000000000031'`,
        ),
        '0',
      );
      await signIn('teacher-a', true);
      const checkedIn = await client.POST(
        '/api/v1/supervision-blocks/{blockId}/presence/check-in',
        {
          params: { path: { blockId } },
          body: {
            enrollmentId: IDS.enrollment,
            presenceId: 'f3000000-0000-4000-8000-000000000011',
          },
        },
      );
      assert.equal(
        checkedIn.response.status,
        200,
        JSON.stringify(checkedIn.error),
      );
      assert.equal(
        (
          await client.POST(
            '/api/v1/session-participants/{participantId}/attendance',
            {
              params: { path: { participantId } },
              body: {
                revisionId: 'f3000000-0000-4000-8000-000000000012',
                state: 'present',
                runId,
                explanation:
                  'Facilitator verified the learner in the paired classroom.',
              },
            },
          )
        ).response.status,
        200,
      );
      assert.equal(
        (
          await client.POST(
            '/api/v1/session-participants/{participantId}/attendance',
            {
              params: { path: { participantId } },
              body: {
                revisionId: 'f3000000-0000-4000-8000-000000000013',
                expectedHead: 'f3000000-0000-4000-8000-000000000012',
                state: 'late',
                runId,
                explanation:
                  'Facilitator verified the learner in the paired classroom.',
              },
            },
          )
        ).response.status,
        200,
      );
      const stale = await client.POST(
        '/api/v1/session-participants/{participantId}/attendance',
        {
          params: { path: { participantId } },
          body: {
            revisionId: 'f3000000-0000-4000-8000-000000000014',
            state: 'absent',
            runId,
            explanation:
              'Facilitator verified the learner in the paired classroom.',
          },
        },
      );
      assert.equal(stale.response.status, 409);
      assert.equal(becomunaError(stale.error)?.code, 'conflict_revision');
      // The facilitator reads the verification window and the full revision
      // history: the correction supersedes the first record and is current.
      const verification = await client.GET(
        '/api/v1/class-sessions/{occurrenceId}/attendance-verification',
        { params: { path: { occurrenceId } } },
      );
      assert.equal(
        verification.response.status,
        200,
        JSON.stringify(verification.error),
      );
      assert.equal(verification.data?.requiresVerification, true);
      assert.equal(verification.data?.runId, runId);
      assert.equal(verification.data?.verificationOpen, true);
      assert.ok(verification.data?.closesAt);
      const attendanceHistory = await client.GET(
        '/api/v1/class-sessions/{occurrenceId}/attendance',
        { params: { path: { occurrenceId }, query: { limit: 10 } } },
      );
      assert.equal(
        attendanceHistory.response.status,
        200,
        JSON.stringify(attendanceHistory.error),
      );
      const revisions = attendanceHistory.data?.items ?? [];
      assert.equal(revisions.length, 2);
      const currentRevision = revisions.find((item) => item.isCurrent);
      assert.equal(
        currentRevision?.revisionId,
        'f3000000-0000-4000-8000-000000000013',
      );
      assert.equal(currentRevision?.state, 'late');
      assert.equal(
        currentRevision?.supersedesId,
        'f3000000-0000-4000-8000-000000000012',
      );
      assert.equal(currentRevision?.participantId, participantId);
      const firstRevision = revisions.find((item) => !item.isCurrent);
      assert.equal(firstRevision?.state, 'present');
      assert.equal(firstRevision?.supersedesId, null);
      // The facilitator can also fetch the playing classroom video.
      const facilitatorMedia = await client.POST(
        '/api/v1/class-runs/{runId}/media/{assetId}/download',
        { params: { path: { runId, assetId: classroomVideoAssetId } } },
      );
      assert.equal(
        facilitatorMedia.response.status,
        200,
        JSON.stringify(facilitatorMedia.error),
      );
      assert.equal(facilitatorMedia.data?.assetId, classroomVideoAssetId);
      const captions = () =>
        client.GET('/api/v1/class-runs/{runId}/media/{assetId}/captions', {
          params: { path: { runId, assetId: classroomVideoAssetId } },
        });
      const captioned = await captions();
      assert.equal(
        captioned.data?.captions,
        captionBytes.toString(),
        JSON.stringify(captioned.error),
      );
      assert.equal(facilitatorMedia.data?.expiresInSeconds, 60);
      assert.equal(
        new URL(facilitatorMedia.data?.url ?? '').protocol,
        'https:',
      );

      await signIn('learner-a');
      const learnerClassroom = await client.GET(
        '/api/v1/class-runs/{runId}/classroom',
        { params: { path: { runId } } },
      );
      assert.equal(learnerClassroom.response.status, 200);
      assert.equal(learnerClassroom.data?.role, 'learner');
      assert.equal(learnerClassroom.data?.participantId, participantId);
      assert.equal(learnerClassroom.data?.openConnectionCount, null);
      assert.equal(learnerClassroom.data?.activities.length, 0);
      // A learner in the session cannot open a delivery.
      const learnerOpen = await client.POST(
        '/api/v1/class-sessions/{occurrenceId}/open',
        {
          params: { path: { occurrenceId } },
          body: { runId: 'f3000000-0000-4000-8000-000000000029' },
        },
      );
      assert.equal(learnerOpen.response.status, 404);
      const deniedPersonalPairing = await client.POST(
        '/api/v1/class-runs/{runId}/personal-device-connections',
        {
          params: { path: { runId } },
          body: {
            participantId,
            connectionId: 'f3000000-0000-4000-8000-000000000040',
            clientId: 'f3000000-0000-4000-8000-000000000041',
            siteId: IDS.site,
            category: 'tablet',
            pairingToken: token,
          },
        },
      );
      assert.equal(deniedPersonalPairing.response.status, 422);
      // An onsite session is not joined online.
      const onlineJoin = await client.POST(
        '/api/v1/class-runs/{runId}/online-connections',
        {
          params: { path: { runId } },
          body: {
            connectionId: 'f3000000-0000-4000-8000-0000000000f0',
            clientId: 'f3000000-0000-4000-8000-0000000000f1',
          },
        },
      );
      assert.equal(onlineJoin.response.status, 422);
      const onlineRun = await client.GET(
        '/api/v1/class-sessions/{occurrenceId}/online-run',
        { params: { path: { occurrenceId } } },
      );
      assert.equal(onlineRun.response.status, 200);
      assert.equal(onlineRun.data?.run, null);
      // Someone signed out is refused, not told there is no session.
      const signedOut = await fetch(
        `${api.baseUrl}/api/v1/class-sessions/${occurrenceId}/online-run`,
      );
      assert.equal(signedOut.status, 401);
      const responseBody = {
        participantId,
        responseId: 'f3000000-0000-4000-8000-000000000015',
        submissionId: 'f3000000-0000-4000-8000-000000000016',
        response: {
          answer: 'Clear and pair explicitly.',
          choices: ['clear', 'pair'],
          confidence: 4,
        },
        assisted: false,
      };
      const activityResponse = await client.POST(
        '/api/v1/activity-releases/{releaseId}/responses',
        { params: { path: { releaseId } }, body: responseBody },
      );
      assert.equal(activityResponse.response.status, 200);
      assert.deepEqual(activityResponse.data, {
        responseId: responseBody.responseId,
        releaseId,
        participantId,
      });
      const responseReplay = await client.POST(
        '/api/v1/activity-releases/{releaseId}/responses',
        { params: { path: { releaseId } }, body: responseBody },
      );
      assert.equal(responseReplay.response.status, 200);
      assert.deepEqual(responseReplay.data, activityResponse.data);
      const changedResponse = await client.POST(
        '/api/v1/activity-releases/{releaseId}/responses',
        {
          params: { path: { releaseId } },
          body: { ...responseBody, response: { answer: 'Changed answer' } },
        },
      );
      assert.equal(changedResponse.response.status, 409);
      await signIn('outsider');
      const unauthorizedClassroom = await client.GET(
        '/api/v1/class-runs/{runId}/classroom',
        { params: { path: { runId } } },
      );
      assert.equal(unauthorizedClassroom.response.status, 404);
      const unauthorizedResponse = await client.POST(
        '/api/v1/activity-releases/{releaseId}/responses',
        { params: { path: { releaseId } }, body: responseBody },
      );
      assert.equal(unauthorizedResponse.response.status, 404);
      // Outsiders cannot read attendance, fetch classroom media or pair a
      // device into the run.
      const outsiderVerification = await client.GET(
        '/api/v1/class-sessions/{occurrenceId}/attendance-verification',
        { params: { path: { occurrenceId } } },
      );
      assert.equal(outsiderVerification.response.status, 404);
      const outsiderHistory = await client.GET(
        '/api/v1/class-sessions/{occurrenceId}/attendance',
        { params: { path: { occurrenceId } } },
      );
      assert.equal(outsiderHistory.response.status, 404);
      const outsiderMedia = await client.POST(
        '/api/v1/class-runs/{runId}/media/{assetId}/download',
        { params: { path: { runId, assetId: classroomVideoAssetId } } },
      );
      assert.equal(outsiderMedia.response.status, 404);
      assert.equal((await captions()).response.status, 404);
      const outsiderPairing = await client.POST(
        '/api/v1/class-runs/{runId}/device-connections',
        {
          params: { path: { runId } },
          body: {
            participantId,
            connectionId: 'f3000000-0000-4000-8000-0000000000e1',
            clientId: 'f3000000-0000-4000-8000-0000000000e2',
            deviceId: 'f3000000-0000-4000-8000-000000000010',
            deviceKey: 'managed-tablet-device-key-0001',
            pairingToken: token,
          },
        },
      );
      assert.equal(outsiderPairing.response.status, 404);
      await signIn('learner-a');
      // A wrong pairing code does not connect the device.
      const wrongCodePairing = await client.POST(
        '/api/v1/class-runs/{runId}/device-connections',
        {
          params: { path: { runId } },
          body: {
            participantId,
            connectionId: 'f3000000-0000-4000-8000-0000000000e3',
            clientId: 'f3000000-0000-4000-8000-0000000000e4',
            deviceId: 'f3000000-0000-4000-8000-000000000010',
            deviceKey: 'managed-tablet-device-key-0001',
            pairingToken: 'INVALIDPAIRING0001',
          },
        },
      );
      assert.ok(
        wrongCodePairing.response.status >= 400,
        `wrong pairing code returned ${wrongCodePairing.response.status}`,
      );
      assert.equal(
        adminPsql(
          DATABASE,
          `SELECT count(*) FROM session_device_connections
            WHERE id IN ('f3000000-0000-4000-8000-0000000000e1',
                         'f3000000-0000-4000-8000-0000000000e3')`,
        ).trim(),
        '0',
      );
      // A registered device proves its key; its id alone does not pair.
      assert.equal(
        (
          await client.POST('/api/v1/class-runs/{runId}/device-connections', {
            params: { path: { runId } },
            body: {
              participantId,
              connectionId: 'f3000000-0000-4000-8000-000000000023',
              clientId: 'f3000000-0000-4000-8000-000000000018',
              deviceId: 'f3000000-0000-4000-8000-000000000010',
              deviceKey: 'not-the-registered-device-key',
              pairingToken: token,
            },
          })
        ).response.status,
        404,
      );
      const pairing = await connectClassroomDevice(
        sdkOptions,
        IDS.organization,
        runId,
        {
          participantId,
          connectionId: 'f3000000-0000-4000-8000-000000000017',
          clientId: 'f3000000-0000-4000-8000-000000000018',
          deviceId: 'f3000000-0000-4000-8000-000000000010',
          deviceKey: 'managed-tablet-device-key-0001',
          pairingToken: token,
        },
      );
      assert.ok(pairing);
      const connectedClassroom = await client.GET(
        '/api/v1/class-runs/{runId}/classroom',
        { params: { path: { runId } } },
      );
      assert.equal(connectedClassroom.response.status, 200);
      assert.equal(
        connectedClassroom.data?.connectionId,
        'f3000000-0000-4000-8000-000000000017',
      );
      assert.equal(
        connectedClassroom.data?.activities[0]?.responseId,
        responseBody.responseId,
      );
      assert.equal(connectedClassroom.data?.activities[0]?.responseCount, null);
      assert.equal(
        adminPsql(
          DATABASE,
          `SELECT count(*) FROM session_device_connections
            WHERE id='f3000000-0000-4000-8000-000000000017'`,
        ).trim(),
        '1',
      );
      // A connected learner without a workspace can fetch the classroom video
      // being played; the database authorizes the open device connection.
      const learnerMedia = await client.POST(
        '/api/v1/class-runs/{runId}/media/{assetId}/download',
        { params: { path: { runId, assetId: classroomVideoAssetId } } },
      );
      assert.equal(
        learnerMedia.response.status,
        200,
        JSON.stringify(learnerMedia.error),
      );
      assert.equal(learnerMedia.data?.assetId, classroomVideoAssetId);
      const selfPaced = await client.GET('/api/v1/classes/{classId}/schedule', {
        params: {
          path: { classId: ready.selfPaced.classId },
          query: { limit: 10 },
        },
      });
      assert.equal(selfPaced.response.status, 200);
      assert.deepEqual(selfPaced.data?.items, []);

      // Closing requires the checked-in primary facilitator, not the backup.
      await signIn('teacher-a', true);
      const facilitatorClassroom = await client.GET(
        '/api/v1/class-runs/{runId}/classroom',
        { params: { path: { runId } } },
      );
      assert.equal(facilitatorClassroom.response.status, 200);
      assert.equal(facilitatorClassroom.data?.role, 'facilitator');
      assert.equal(facilitatorClassroom.data?.openConnectionCount, 1);
      assert.equal(facilitatorClassroom.data?.activities[0]?.responseCount, 1);
      assert.equal(facilitatorClassroom.data?.activities[0]?.responseId, null);
      const closeBody = {
        eventId: 'f3000000-0000-4000-8000-000000000042',
        requestId: 'f3000000-0000-4000-8000-000000000043',
      };
      const close = await client.POST(
        '/api/v1/activity-releases/{releaseId}/close',
        { params: { path: { releaseId } }, body: closeBody },
      );
      assert.equal(close.response.status, 200);
      const closeReplay = await client.POST(
        '/api/v1/activity-releases/{releaseId}/close',
        { params: { path: { releaseId } }, body: closeBody },
      );
      assert.equal(closeReplay.response.status, 200);
      assert.deepEqual(closeReplay.data, close.data);
      await signIn('learner-a');
      const afterClose = await client.POST(
        '/api/v1/activity-releases/{releaseId}/responses',
        {
          params: { path: { releaseId } },
          body: {
            ...responseBody,
            responseId: 'f3000000-0000-4000-8000-000000000044',
            submissionId: 'f3000000-0000-4000-8000-000000000045',
          },
        },
      );
      assert.ok(afterClose.response.status >= 400);
      const closedClassroom = await client.GET(
        '/api/v1/class-runs/{runId}/classroom',
        { params: { path: { runId } } },
      );
      assert.ok(closedClassroom.data?.activities[0]?.closedAt);
      const leaveRegistered = await client.POST(
        '/api/v1/session-device-connections/{connectionId}/disconnect',
        {
          params: {
            path: { connectionId: 'f3000000-0000-4000-8000-000000000017' },
          },
        },
      );
      assert.equal(leaveRegistered.response.status, 200);
      // The site device manager approves a revision permitting personal devices.
      await signIn('staff-a', true);
      const byod = await client.PUT('/api/v1/sites/{siteId}/device-policy', {
        params: { path: { siteId: IDS.site } },
        body: {
          policyId: 'f3000000-0000-4000-8000-000000000046',
          expectedRevision: 2,
          sharedDeviceRequired: false,
          managedAssessmentsRequired: false,
          idleTimeoutMinutes: 10,
          allowedCategories: ['tablet'],
        },
      });
      assert.equal(byod.response.status, 200);
      assert.equal(byod.data?.revision, 3);
      await signIn('learner-a');
      const personalBody = {
        participantId,
        connectionId: 'f3000000-0000-4000-8000-000000000047',
        clientId: 'f3000000-0000-4000-8000-000000000048',
        siteId: IDS.site,
        category: 'tablet',
        pairingToken: token,
      };
      const personal = await client.POST(
        '/api/v1/class-runs/{runId}/personal-device-connections',
        { params: { path: { runId } }, body: personalBody },
      );
      assert.equal(
        personal.response.status,
        200,
        JSON.stringify(personal.error),
      );
      const personalReplay = await client.POST(
        '/api/v1/class-runs/{runId}/personal-device-connections',
        { params: { path: { runId } }, body: personalBody },
      );
      assert.deepEqual(personalReplay.data, personal.data);
      assert.equal(personalReplay.response.status, 200);
      assert.equal(
        adminPsql(
          DATABASE,
          `SELECT count(*) FROM session_device_connections
            WHERE id='${personalBody.connectionId}'
              AND registered_device_id IS NULL
              AND device_policy_id='f3000000-0000-4000-8000-000000000046'`,
        ).trim(),
        '1',
      );
      const personalHeartbeat = await client.POST(
        '/api/v1/session-device-connections/{connectionId}/heartbeat',
        { params: { path: { connectionId: personalBody.connectionId } } },
      );
      assert.equal(personalHeartbeat.response.status, 200);
      assert.equal(
        personalHeartbeat.data?.connectionId,
        personalBody.connectionId,
      );
      assert.equal(
        adminPsql(
          DATABASE,
          `SELECT count(*) FROM session_device_connections
            WHERE id='${personalBody.connectionId}' AND last_contact_at IS NOT NULL`,
        ).trim(),
        '1',
      );
      await signIn('outsider');
      const outsiderHeartbeat = await client.POST(
        '/api/v1/session-device-connections/{connectionId}/heartbeat',
        { params: { path: { connectionId: personalBody.connectionId } } },
      );
      assert.equal(outsiderHeartbeat.response.status, 404);
      await signIn('learner-a');
      const personalReadback = await client.GET(
        '/api/v1/class-runs/{runId}/classroom',
        { params: { path: { runId } } },
      );
      assert.equal(
        personalReadback.data?.connectionId,
        personalBody.connectionId,
      );
      await signIn('teacher-a', true);
      const pollId = 'f3000000-0000-4000-8000-000000000049';
      const pollBody = {
        releaseId: pollId,
        eventId: 'f3000000-0000-4000-8000-00000000004a',
        requestId: 'f3000000-0000-4000-8000-00000000004b',
        prompt: {
          kind: 'poll',
          title: 'Which device is permitted?',
          body: 'Choose one.',
          options: ['Tablet', 'Phone'],
        },
      };
      const invalidPoll = await client.POST(
        '/api/v1/class-runs/{runId}/activities',
        {
          params: { path: { runId } },
          body: {
            ...pollBody,
            prompt: { ...pollBody.prompt, options: ['Tablet', 'Tablet'] },
          },
        },
      );
      assert.equal(invalidPoll.response.status, 422);
      const poll = await client.POST('/api/v1/class-runs/{runId}/activities', {
        params: { path: { runId } },
        body: pollBody,
      });
      assert.equal(poll.response.status, 200);
      const staffConnections = await client.GET(
        '/api/v1/class-runs/{runId}/classroom',
        { params: { path: { runId } } },
      );
      assert.equal(
        staffConnections.data?.connections[0]?.id,
        personalBody.connectionId,
      );
      assert.equal(staffConnections.data?.connections[0]?.recentlySeen, true);
      assert.ok(staffConnections.data?.connections[0]?.lastContactAt);
      assert.ok(
        (staffConnections.data?.media ?? []).some(
          (item) => item.assetId === classroomVideoAssetId,
        ),
      );
      // The run already played the selected video earlier in this journey.
      assert.equal(
        staffConnections.data?.playback?.assetId,
        classroomVideoAssetId,
      );
      assert.equal(staffConnections.data?.playback?.playing, true);
      const unauthorizedVideo = await client.POST(
        '/api/v1/class-runs/{runId}/media-control',
        {
          params: { path: { runId } },
          body: {
            assetId: 'f3000000-0000-4000-8000-000000000051',
            command: 'pause',
            positionSeconds: 0,
            eventId: 'f3000000-0000-4000-8000-000000000052',
            requestId: 'f3000000-0000-4000-8000-000000000053',
          },
        },
      );
      assert.equal(unauthorizedVideo.response.status, 422);
      await signIn('learner-a');
      const pollRead = await client.GET(
        '/api/v1/class-runs/{runId}/classroom',
        { params: { path: { runId } } },
      );
      assert.deepEqual(pollRead.data?.connections, []);
      const ownPoll = pollRead.data?.activities.find(
        (item) => item.id === pollId,
      );
      assert.deepEqual(ownPoll?.options, ['Tablet', 'Phone']);
      assert.deepEqual(ownPoll?.pollResults, []);
      const voteBody = {
        participantId,
        responseId: 'f3000000-0000-4000-8000-00000000004c',
        submissionId: 'f3000000-0000-4000-8000-00000000004d',
        response: { answer: 'Tablet' },
        assisted: false,
      };
      const invalidVote = await client.POST(
        '/api/v1/activity-releases/{releaseId}/responses',
        {
          params: { path: { releaseId: pollId } },
          body: { ...voteBody, response: { answer: 'Other' } },
        },
      );
      assert.equal(invalidVote.response.status, 422);
      const vote = await client.POST(
        '/api/v1/activity-releases/{releaseId}/responses',
        { params: { path: { releaseId: pollId } }, body: voteBody },
      );
      assert.equal(vote.response.status, 200);
      const voteReplay = await client.POST(
        '/api/v1/activity-releases/{releaseId}/responses',
        { params: { path: { releaseId: pollId } }, body: voteBody },
      );
      assert.deepEqual(voteReplay.data, vote.data);
      assert.equal(voteReplay.response.status, 200);
      const liveLearnerPoll = await client.GET(
        '/api/v1/class-runs/{runId}/classroom',
        { params: { path: { runId } } },
      );
      assert.deepEqual(
        liveLearnerPoll.data?.activities.find((item) => item.id === pollId)
          ?.pollResults,
        [],
      );
      const duplicateVote = await client.POST(
        '/api/v1/activity-releases/{releaseId}/responses',
        {
          params: { path: { releaseId: pollId } },
          body: {
            ...voteBody,
            responseId: 'f3000000-0000-4000-8000-00000000004e',
            submissionId: 'f3000000-0000-4000-8000-00000000004f',
            response: { answer: 'Phone' },
          },
        },
      );
      assert.equal(duplicateVote.response.status, 409);
      const hand = (raised: boolean) =>
        client.PUT('/api/v1/session-device-connections/{connectionId}/hand', {
          params: { path: { connectionId: personalBody.connectionId } },
          body: { raised },
        });
      const showPoll = (shown: boolean) =>
        client.PUT('/api/v1/activity-releases/{releaseId}/results', {
          params: { path: { releaseId: pollId } },
          body: { shown },
        });
      const classNow = async () =>
        (
          await client.GET('/api/v1/class-runs/{runId}/classroom', {
            params: { path: { runId } },
          })
        ).data;
      // The learner raises a hand on their own place. They are in the room,
      // not in the video, so other learners are not told.
      assert.equal((await hand(true)).response.status, 200);
      const raised = await classNow();
      assert.ok(raised?.handRaisedAt);
      assert.deepEqual(raised?.raisedHands, []);
      assert.deepEqual(raised?.planned, []);
      // Raising it again keeps its turn.
      assert.equal((await hand(true)).response.status, 200);
      assert.equal((await classNow())?.handRaisedAt, raised?.handRaisedAt);
      // A learner does not decide when the class sees the counts.
      assert.equal((await showPoll(true)).response.status, 404);
      await signIn('teacher-a', true);
      const seen = await classNow();
      assert.equal(seen?.raisedHands.length, 1);
      assert.equal(
        seen?.raisedHands[0]?.connectionId,
        personalBody.connectionId,
      );
      assert.ok((seen?.planned.length ?? 0) > 0);
      // The teacher answers the hand, and raises none for somebody else.
      assert.equal((await hand(false)).response.status, 200);
      assert.deepEqual((await classNow())?.raisedHands, []);
      assert.equal((await hand(true)).response.status, 404);
      const aggregate = await client.GET(
        '/api/v1/class-runs/{runId}/classroom',
        { params: { path: { runId } } },
      );
      assert.deepEqual(
        aggregate.data?.activities.find((item) => item.id === pollId)
          ?.pollResults,
        [
          { option: 'Tablet', count: 1 },
          { option: 'Phone', count: 0 },
        ],
      );
      credentials.replace('');
      const publicClient = createBecomunaClient({
        baseUrl: sdkOptions.baseUrl,
        accessToken: credentials.accessToken,
      });
      const presentation = await publicClient.POST(
        '/api/v1/class-runs/{runId}/presentation/read',
        { params: { path: { runId } }, body: { pairingToken: token } },
      );
      assert.equal(presentation.response.status, 200);
      assert.equal(presentation.data?.role, 'presentation');
      assert.deepEqual(presentation.data?.connections, []);
      assert.equal(presentation.data?.participantId, null);
      assert.equal(presentation.data?.playback?.assetId, classroomVideoAssetId);
      const presentationMedia = await publicClient.POST(
        '/api/v1/class-runs/{runId}/presentation/media/{assetId}/download',
        {
          params: { path: { runId, assetId: classroomVideoAssetId } },
          body: { pairingToken: token },
        },
      );
      assert.equal(presentationMedia.response.status, 200);
      assert.equal(presentationMedia.data?.assetId, classroomVideoAssetId);
      assert.equal(presentationMedia.data?.expiresInSeconds, 60);
      assert.equal(
        new URL(presentationMedia.data?.url ?? '').protocol,
        'https:',
      );
      const shownCaptions = (pairingToken: string) =>
        publicClient.POST(
          '/api/v1/class-runs/{runId}/presentation/media/{assetId}/captions',
          {
            params: { path: { runId, assetId: classroomVideoAssetId } },
            body: { pairingToken },
          },
        );
      const captionsShown = await shownCaptions(token);
      assert.equal(captionsShown.data?.captions, captionBytes.toString());
      const captionsDenied = await shownCaptions('INVALIDPAIRING0001');
      assert.equal(captionsDenied.data?.captions ?? null, null);
      const deniedPresentationMedia = await publicClient.POST(
        '/api/v1/class-runs/{runId}/presentation/media/{assetId}/download',
        {
          params: { path: { runId, assetId: classroomVideoAssetId } },
          body: { pairingToken: 'INVALIDPAIRING0001' },
        },
      );
      assert.equal(deniedPresentationMedia.response.status, 404);
      // The room screen has no counts until the teacher shows them.
      assert.deepEqual(
        presentation.data?.activities.find((item) => item.id === pollId)
          ?.pollResults,
        [],
      );
      const roomScreenPoll = async () => {
        credentials.replace('');
        const read = await publicClient.POST(
          '/api/v1/class-runs/{runId}/presentation/read',
          { params: { path: { runId } }, body: { pairingToken: token } },
        );
        return read.data?.activities.find((item) => item.id === pollId);
      };
      await signIn('teacher-a', true);
      assert.equal((await showPoll(true)).response.status, 200);
      const shownPoll = await roomScreenPoll();
      assert.equal(shownPoll?.resultsShown, true);
      assert.deepEqual(shownPoll?.pollResults, [
        { option: 'Tablet', count: 1 },
        { option: 'Phone', count: 0 },
      ]);
      await signIn('learner-a');
      assert.equal(
        (await classNow())?.activities.find((item) => item.id === pollId)
          ?.pollResults.length,
        2,
      );
      await signIn('teacher-a', true);
      assert.equal((await showPoll(false)).response.status, 200);
      assert.deepEqual((await roomScreenPoll())?.pollResults, []);
      const badPairing = await publicClient.POST(
        '/api/v1/class-runs/{runId}/presentation/read',
        {
          params: { path: { runId } },
          body: { pairingToken: 'INVALIDPAIRING0001' },
        },
      );
      assert.equal(badPairing.response.status, 404);
      await signIn('teacher-a', true);
      assert.equal(
        adminPsql(
          DATABASE,
          `SELECT count(*) FROM session_activity_responses WHERE release_id='${pollId}'`,
        ).trim(),
        '1',
      );
      await signIn('learner-a');
      const personalLeave = await client.POST(
        '/api/v1/session-device-connections/{connectionId}/disconnect',
        { params: { path: { connectionId: personalBody.connectionId } } },
      );
      assert.equal(personalLeave.response.status, 200);
      const disconnectedHeartbeat = await client.POST(
        '/api/v1/session-device-connections/{connectionId}/heartbeat',
        { params: { path: { connectionId: personalBody.connectionId } } },
      );
      assert.equal(disconnectedHeartbeat.response.status, 404);
      await signIn('teacher-a', true);
      await signIn('learner-a');
      const reconnectBody = {
        ...personalBody,
        connectionId: 'f3000000-0000-4000-8000-000000000065',
        clientId: 'f3000000-0000-4000-8000-000000000066',
      };
      const reconnect = await client.POST(
        '/api/v1/class-runs/{runId}/personal-device-connections',
        { params: { path: { runId } }, body: reconnectBody },
      );
      assert.equal(reconnect.response.status, 200);
      const reconnectedState = await client.GET(
        '/api/v1/class-runs/{runId}/classroom',
        { params: { path: { runId } } },
      );
      assert.equal(
        reconnectedState.data?.connectionId,
        reconnectBody.connectionId,
      );
      assert.equal(
        reconnectedState.data?.activities.find((item) => item.id === pollId)
          ?.responseId,
        voteBody.responseId,
      );
      await signIn('outsider');
      const deniedDisconnect = await client.POST(
        '/api/v1/session-device-connections/{connectionId}/disconnect',
        { params: { path: { connectionId: reconnectBody.connectionId } } },
      );
      assert.equal(deniedDisconnect.response.status, 404);
      await signIn('teacher-a', true);
      const staffDisconnect = await client.POST(
        '/api/v1/session-device-connections/{connectionId}/disconnect',
        { params: { path: { connectionId: reconnectBody.connectionId } } },
      );
      assert.equal(staffDisconnect.response.status, 200);
      const staffDisconnectReplay = await client.POST(
        '/api/v1/session-device-connections/{connectionId}/disconnect',
        { params: { path: { connectionId: reconnectBody.connectionId } } },
      );
      assert.equal(staffDisconnectReplay.response.status, 200);
      assert.deepEqual(staffDisconnectReplay.data, staffDisconnect.data);
      assert.equal(
        adminPsql(
          DATABASE,
          `SELECT count(*) FROM session_device_connections
           WHERE id='${reconnectBody.connectionId}' AND disconnected_at IS NOT NULL`,
        ).trim(),
        '1',
      );
      await signIn('learner-a');
      const revokedContact = await client.POST(
        '/api/v1/session-device-connections/{connectionId}/heartbeat',
        { params: { path: { connectionId: reconnectBody.connectionId } } },
      );
      assert.equal(revokedContact.response.status, 404);
      const disconnectedState = await client.GET(
        '/api/v1/class-runs/{runId}/classroom',
        { params: { path: { runId } } },
      );
      assert.equal(disconnectedState.data?.connectionId, null);
      assert.equal(
        disconnectedState.data?.activities.find((item) => item.id === pollId)
          ?.responseId,
        voteBody.responseId,
      );
      await signIn('teacher-a', true);
      const assistedReleaseId = 'f3000000-0000-4000-8000-000000000060';
      const assistedRelease = await client.POST(
        '/api/v1/class-runs/{runId}/activities',
        {
          params: { path: { runId } },
          body: {
            releaseId: assistedReleaseId,
            eventId: 'f3000000-0000-4000-8000-000000000061',
            requestId: 'f3000000-0000-4000-8000-000000000062',
            prompt: {
              kind: 'poll',
              title: 'No-device participation',
              body: 'Which approach did you choose?',
              options: ['Independent', 'With guidance'],
            },
          },
        },
      );
      assert.equal(assistedRelease.response.status, 200);
      const assistedBody = {
        participantId,
        responseId: 'f3000000-0000-4000-8000-000000000063',
        submissionId: 'f3000000-0000-4000-8000-000000000064',
        response: { answer: 'With guidance' },
        assisted: true,
      };
      await signIn('learner-a');
      const deniedAssisted = await client.POST(
        '/api/v1/activity-releases/{releaseId}/responses',
        {
          params: { path: { releaseId: assistedReleaseId } },
          body: assistedBody,
        },
      );
      assert.equal(deniedAssisted.response.status, 404);
      await signIn('teacher-a', true);
      const assisted = await client.POST(
        '/api/v1/activity-releases/{releaseId}/responses',
        {
          params: { path: { releaseId: assistedReleaseId } },
          body: assistedBody,
        },
      );
      assert.equal(
        assisted.response.status,
        200,
        JSON.stringify(assisted.error),
      );
      const assistedReplay = await client.POST(
        '/api/v1/activity-releases/{releaseId}/responses',
        {
          params: { path: { releaseId: assistedReleaseId } },
          body: assistedBody,
        },
      );
      assert.equal(assistedReplay.response.status, 200);
      assert.deepEqual(assistedReplay.data, assisted.data);
      assert.equal(
        adminPsql(
          DATABASE,
          `SELECT count(*) FROM session_activity_responses
           WHERE id='${assistedBody.responseId}'
             AND participant_id='${participantId}' AND assisted
             AND response->>'answer'='With guidance'
             AND recorded_by<>'${IDS.learner}'
             AND NOT EXISTS (
               SELECT 1 FROM session_device_connections
               WHERE run_id='${runId}' AND participant_id='${participantId}'
                 AND disconnected_at IS NULL
             )`,
        ).trim(),
        '1',
      );
      const assistedReadback = await client.GET(
        '/api/v1/class-runs/{runId}/classroom',
        { params: { path: { runId } } },
      );
      assert.equal(
        assistedReadback.data?.activities.find(
          (item) => item.id === assistedReleaseId,
        )?.responseCount,
        1,
      );
      await signIn('learner-a');
      const learnerReceipt = await client.GET(
        '/api/v1/class-runs/{runId}/classroom',
        { params: { path: { runId } } },
      );
      assert.equal(
        learnerReceipt.data?.activities.find(
          (item) => item.id === assistedReleaseId,
        )?.responseId,
        assistedBody.responseId,
      );
      await signIn('staff-a', true);
      // A backup who has not checked in cannot take the room.
      const uncheckedHandoff = await client.POST(
        '/api/v1/supervision-blocks/{blockId}/handoff',
        {
          params: { path: { blockId } },
          body: {
            outgoingId: primaryId,
            incomingId: backupId,
            newPrimaryId: 'f3000000-0000-4000-8000-00000000002a',
            eventId: 'f3000000-0000-4000-8000-00000000002b',
            requestId: 'f3000000-0000-4000-8000-00000000002c',
            reason: 'Unchecked backup',
          },
        },
      );
      assert.equal(uncheckedHandoff.response.status, 422);
      assert.equal(
        adminRead(
          DATABASE,
          `SELECT count(*) FROM supervision_staff
           WHERE id='f3000000-0000-4000-8000-00000000002a'`,
        ),
        '0',
      );
      assert.equal(
        (
          await client.POST(
            '/api/v1/supervision-assignments/{supervisionStaffId}/duty',
            {
              params: { path: { supervisionStaffId: backupId } },
              body: {
                eventId: 'f3000000-0000-4000-8000-000000000019',
                requestId: 'f3000000-0000-4000-8000-00000000001a',
                action: 'check_in',
              },
            },
          )
        ).response.status,
        200,
      );
      const handoffId = 'f3000000-0000-4000-8000-00000000001b';
      assert.equal(
        (
          await client.POST('/api/v1/supervision-blocks/{blockId}/handoff', {
            params: { path: { blockId } },
            body: {
              outgoingId: primaryId,
              incomingId: backupId,
              newPrimaryId: handoffId,
              eventId: 'f3000000-0000-4000-8000-00000000001c',
              requestId: 'f3000000-0000-4000-8000-00000000001d',
              reason: 'Scheduled primary handoff',
            },
          })
        ).response.status,
        200,
      );
      // The session cannot finish while a learner is still in the room.
      const finishWithLearner = await client.POST(
        '/api/v1/class-sessions/{occurrenceId}/finish',
        {
          params: { path: { occurrenceId } },
          body: {
            runId,
            eventId: 'f3000000-0000-4000-8000-00000000002d',
            requestId: 'f3000000-0000-4000-8000-00000000002e',
          },
        },
      );
      assert.equal(finishWithLearner.response.status, 422);
      assert.equal(
        adminRead(
          DATABASE,
          `SELECT (SELECT state FROM session_delivery_runs WHERE id='${runId}')
             || '|' || (SELECT count(*) FROM physical_presence
               WHERE block_id='${blockId}' AND departed_at IS NULL)`,
        ),
        'running|1',
      );
      // A valid collector authorization is not sufficient: the actor must
      // also have the current room supervision authority.
      await signIn('outsider');
      const deniedPickupActor = await client.POST(
        '/api/v1/room-presence/{presenceId}/authorized-checkout',
        {
          params: {
            path: {
              presenceId: 'f3000000-0000-4000-8000-000000000011',
            },
          },
          body: {
            collectorId: IDS.collector,
            authorizationId: pickup.authorizationId,
            eventId: 'f3000000-0000-4000-8000-00000000001f',
          },
        },
      );
      assert.equal(deniedPickupActor.response.status, 404);
      await signIn('staff-a', true);
      const deniedPickup = await client.POST(
        '/api/v1/room-presence/{presenceId}/authorized-checkout',
        {
          params: {
            path: {
              presenceId: 'f3000000-0000-4000-8000-000000000011',
            },
          },
          body: {
            collectorId: IDS.outsider,
            authorizationId: pickup.authorizationId,
            eventId: 'f3000000-0000-4000-8000-00000000001e',
          },
        },
      );
      assert.equal(deniedPickup.response.status, 404);
      // Revocation of the specific guardian authority must invalidate its
      // pickup authorization, even when another authority for the same
      // guardian and learner remains active.
      const revokedAuthorityId = pickup.namedAuthorityId;
      const pickupPresenceId = 'f3000000-0000-4000-8000-000000000011';
      const readCollectors = () =>
        client.GET('/api/v1/room-presence/{presenceId}/release-collectors', {
          params: { path: { presenceId: pickupPresenceId } },
        });
      const named = (await readCollectors()).data?.items.find(
        (item) => item.authorizationId === pickup.namedAuthorizationId,
      );
      assert.ok(named, 'the neighbor may collect until the record ends');
      const revocation = await client.POST(
        '/api/v1/guardian-authorities/{authorityId}/revocation',
        { params: { path: { authorityId: revokedAuthorityId } } },
      );
      assert.equal(
        revocation.response.status,
        200,
        JSON.stringify(revocation.error),
      );
      assert.equal(revocation.data?.authorityId, revokedAuthorityId);
      assert.ok(revocation.data?.revokedAt);
      await signIn('staff-a', true);
      const revokedPickup = await client.POST(
        '/api/v1/room-presence/{presenceId}/authorized-checkout',
        {
          params: {
            path: {
              presenceId: 'f3000000-0000-4000-8000-000000000011',
            },
          },
          body: {
            collectorId: named.collectorId,
            authorizationId: named.authorizationId,
            eventId: 'f3000000-0000-4000-8000-00000000001f',
          },
        },
      );
      assert.equal(revokedPickup.response.status, 404);
      assert.equal(
        adminPsql(
          DATABASE,
          `SELECT revoked_at IS NOT NULL FROM guardian_authorities
           WHERE id='${revokedAuthorityId}'`,
        ).trim(),
        't',
      );
      // Rejected requests may not release the learner or create a receipt.
      assert.equal(
        adminPsql(
          DATABASE,
          `SELECT
             (SELECT count(*) FROM physical_presence
              WHERE id='f3000000-0000-4000-8000-000000000011' AND departed_at IS NULL)
             || '|' ||
             (SELECT count(*) FROM pickup_events
              WHERE presence_id='f3000000-0000-4000-8000-000000000011')`,
        ).trim(),
        '1|0',
      );
      // The room's current supervising staff read exactly the currently
      // verified collectors: the revoked authorization is gone, a custody
      // hold hides every collector, and an outsider reads nothing.
      const collectors = await readCollectors();
      assert.equal(
        collectors.response.status,
        200,
        JSON.stringify(collectors.error),
      );
      assert.deepEqual(
        collectors.data?.items.map((item) => [
          item.authorizationId,
          item.collectorId,
        ]),
        [[pickup.authorizationId, IDS.collector]],
      );
      const hold = expectOk(
        'custody hold',
        await client.POST('/api/v1/student-custody-holds', {
          body: {
            operationId: IDS.operation,
            personId: IDS.learner,
            reason: 'Court order',
            validFrom: new Date(Date.now() - 60_000).toISOString(),
            idempotencyKey: randomUUID(),
          },
        }),
      );
      const heldCollectors = await readCollectors();
      assert.equal(heldCollectors.response.status, 200);
      assert.deepEqual(heldCollectors.data?.items, []);
      const holdPath = { custodyHoldId: hold.custodyHoldId };
      const { releaseId: liftId } = expectOk(
        'ask to lift the hold',
        await client.POST(
          '/api/v1/student-custody-holds/{custodyHoldId}/releases',
          {
            params: { path: holdPath },
            body: {
              operationId: IDS.operation,
              basis: 'court_order',
              evidence: 'Order 12 seen on Monday',
              idempotencyKey: randomUUID(),
            },
          },
        ),
      );
      await signIn(PEOPLE.secondOffice.subject, true);
      expectOk(
        'lift the hold',
        await client.POST(
          '/api/v1/student-custody-holds/{custodyHoldId}/releases/{releaseId}/decision',
          {
            params: { path: { ...holdPath, releaseId: liftId } },
            body: {
              operationId: IDS.operation,
              decision: 'approved',
              note: 'I read the court order',
            },
          },
        ),
      );
      await signIn('outsider');
      const outsiderCollectors = await readCollectors();
      assert.equal(outsiderCollectors.response.status, 404);
      await signIn('staff-a', true);
      assert.equal(
        (
          await client.POST(
            '/api/v1/room-presence/{presenceId}/authorized-checkout',
            {
              params: {
                path: {
                  presenceId: 'f3000000-0000-4000-8000-000000000011',
                },
              },
              body: {
                collectorId: IDS.collector,
                authorizationId: pickup.authorizationId,
                eventId: 'f3000000-0000-4000-8000-00000000001f',
              },
            },
          )
        ).response.status,
        200,
      );
      assert.equal(
        (
          await client.POST(
            '/api/v1/room-presence/{presenceId}/authorized-checkout',
            {
              params: {
                path: {
                  presenceId: 'f3000000-0000-4000-8000-000000000011',
                },
              },
              body: {
                collectorId: IDS.collector,
                authorizationId: pickup.authorizationId,
                eventId: 'f3000000-0000-4000-8000-00000000001f',
              },
            },
          )
        ).response.status,
        200,
      );
      // An accepted pickup is replayable only with the original payload.
      const changedPickupReplay = await client.POST(
        '/api/v1/room-presence/{presenceId}/authorized-checkout',
        {
          params: {
            path: {
              presenceId: 'f3000000-0000-4000-8000-000000000011',
            },
          },
          body: {
            collectorId: IDS.outsider,
            authorizationId: pickup.authorizationId,
            eventId: 'f3000000-0000-4000-8000-00000000001f',
          },
        },
      );
      assert.equal(changedPickupReplay.response.status, 409);
      assert.equal(
        adminPsql(
          DATABASE,
          `SELECT count(*) FROM pickup_events
           WHERE presence_id='f3000000-0000-4000-8000-000000000011'`,
        ).trim(),
        '1',
      );
      assert.equal(
        (
          await client.POST(
            '/api/v1/session-device-connections/{connectionId}/disconnect',
            {
              params: {
                path: {
                  connectionId: 'f3000000-0000-4000-8000-000000000017',
                },
              },
            },
          )
        ).response.status,
        200,
      );
      assert.equal(
        (
          await client.POST(
            '/api/v1/supervision-assignments/{supervisionStaffId}/duty',
            {
              params: { path: { supervisionStaffId: handoffId } },
              body: {
                eventId: 'f3000000-0000-4000-8000-000000000020',
                requestId: 'f3000000-0000-4000-8000-000000000021',
                action: 'check_out',
              },
            },
          )
        ).response.status,
        200,
      );
      assert.equal(
        (
          await client.POST(
            '/api/v1/supervision-assignments/{supervisionStaffId}/duty',
            {
              params: { path: { supervisionStaffId: handoffId } },
              body: {
                eventId: 'f3000000-0000-4000-8000-000000000020',
                requestId: 'f3000000-0000-4000-8000-000000000021',
                action: 'check_out',
              },
            },
          )
        ).response.status,
        200,
      );
      // The primary released by the handoff can no longer finish the session.
      await signIn('teacher-a', true);
      const releasedFinish = await client.POST(
        '/api/v1/class-sessions/{occurrenceId}/finish',
        {
          params: { path: { occurrenceId } },
          body: {
            runId,
            eventId: 'f3000000-0000-4000-8000-00000000002f',
            requestId: 'f3000000-0000-4000-8000-000000000030',
          },
        },
      );
      assert.equal(releasedFinish.response.status, 404);
      await signIn('staff-a', true);
      assert.equal(
        (
          await client.POST('/api/v1/class-sessions/{occurrenceId}/finish', {
            params: { path: { occurrenceId } },
            body: {
              runId,
              eventId: 'f3000000-0000-4000-8000-000000000022',
              requestId: 'f3000000-0000-4000-8000-000000000023',
            },
          })
        ).response.status,
        200,
      );

      const chain = adminPsql(
        DATABASE,
        `SELECT
           (SELECT state FROM class_sessions WHERE id='${occurrenceId}') || '|' ||
           (SELECT state FROM session_delivery_runs WHERE id='${runId}') || '|' ||
           (SELECT count(*) FROM physical_presence WHERE block_id='${blockId}' AND departed_at IS NULL) || '|' ||
           (SELECT count(*) FROM session_device_connections WHERE run_id='${runId}' AND disconnected_at IS NULL) || '|' ||
           (SELECT state FROM session_attendance WHERE participant_id='${participantId}' AND is_current) || '|' ||
           (SELECT decision FROM pickup_events WHERE presence_id='f3000000-0000-4000-8000-000000000011')`,
      ).trim();
      assert.equal(chain, 'completed|ended|0|0|late|released');
      const activityEvidence = adminPsql(
        DATABASE,
        `SELECT jsonb_build_object(
           'prompt', (SELECT prompt FROM session_activity_releases WHERE id='${releaseId}'),
           'response', (SELECT response FROM session_activity_responses WHERE id='${responseBody.responseId}'),
           'releaseCount', (SELECT count(*) FROM session_activity_releases WHERE run_id='${runId}'),
           'responseCount', (SELECT count(*) FROM session_activity_responses WHERE release_id='${releaseId}'),
           'releaseEventCount', (SELECT count(*) FROM session_control_events WHERE run_id='${runId}' AND command='release'),
           'assisted', (SELECT assisted FROM session_activity_responses WHERE id='${responseBody.responseId}')
         )`,
      );
      assert.deepEqual(JSON.parse(activityEvidence), {
        prompt: releaseBody.prompt,
        response: responseBody.response,
        releaseCount: 3,
        responseCount: 1,
        releaseEventCount: 3,
        assisted: false,
      });
      assert.equal(
        adminPsql(
          DATABASE,
          `SELECT count(*) FROM session_delivery_runs WHERE id='${runId}'
             AND pairing_digest IS NULL AND pairing_expires_at IS NULL`,
        ).trim(),
        '1',
      );
      credentials.replace('');
      const endedPublicClient = createBecomunaClient({
        baseUrl: sdkOptions.baseUrl,
        accessToken: credentials.accessToken,
      });
      const endedPresentation = await endedPublicClient.POST(
        '/api/v1/class-runs/{runId}/presentation/read',
        {
          params: { path: { runId } },
          body: { pairingToken: token },
        },
      );
      assert.equal(endedPresentation.response.status, 200);
      assert.equal(endedPresentation.data?.state, 'ended');
      assert.equal(endedPresentation.data?.role, 'presentation');
      assert.deepEqual(endedPresentation.data?.activities, []);
      assert.equal(endedPresentation.data?.playback, null);
      await signIn('teacher-a', true);
      // Historical reporting reads the same authorized run after closure.
      const historical = await client.GET(
        '/api/v1/class-runs/{runId}/classroom',
        { params: { path: { runId } } },
      );
      assert.equal(historical.response.status, 200);
      assert.equal(historical.data?.role, 'facilitator');
      assert.equal(historical.data?.state, 'ended');
      assert.equal(historical.data?.occurrenceId, occurrenceId);
      assert.equal(historical.data?.openConnectionCount, 0);
      assert.deepEqual(historical.data?.connections, []);
      assert.equal(historical.data?.pairingExpiresAt, null);
      assert.equal(historical.data?.playback, null);
      const historicalCounts = adminPsql(
        DATABASE,
        `SELECT jsonb_build_object(
          'releases', count(DISTINCT rel.id),
          'closed', count(DISTINCT rel.id) FILTER (WHERE rel.closed_at IS NOT NULL),
          'participantActivityResponses', count(DISTINCT (ar.release_id, ar.participant_id))
            FILTER (WHERE ar.id IS NOT NULL)
        ) FROM session_activity_releases rel
        LEFT JOIN session_activity_responses ar ON ar.release_id=rel.id
        WHERE rel.run_id='${runId}'`,
      );
      const historicalActivities = historical.data?.activities ?? [];
      assert.deepEqual(
        {
          releases: historicalActivities.length,
          closed: historicalActivities.filter((item) => item.closedAt !== null)
            .length,
          participantActivityResponses: historicalActivities.reduce(
            (sum, item) => sum + (item.responseCount ?? 0),
            0,
          ),
        },
        JSON.parse(historicalCounts),
      );
      assert.deepEqual(
        historicalActivities.map((item) => item.id).sort(),
        [releaseId, pollId, assistedReleaseId].sort(),
      );
      await signIn('learner-a');
      const historicalLearner = await client.GET(
        '/api/v1/class-runs/{runId}/classroom',
        { params: { path: { runId } } },
      );
      assert.equal(historicalLearner.response.status, 200);
      assert.equal(historicalLearner.data?.role, 'learner');
      assert.equal(historicalLearner.data?.openConnectionCount, null);
      assert.ok(
        historicalLearner.data?.activities.every(
          (item) =>
            item.responseCount === null &&
            (item.pollResults.length === 0 ||
              (item.closedAt !== null && item.options.length > 0)),
        ),
      );
      await signIn('outsider');
      const deniedHistorical = await client.GET(
        '/api/v1/class-runs/{runId}/classroom',
        { params: { path: { runId } } },
      );
      assert.equal(deniedHistorical.response.status, 404);
      await signIn('staff-a', true);

      const facilitated = await client.GET('/api/v1/facilitated-sessions', {
        params: { query: { limit: 10 } },
      });
      assert.equal(facilitated.response.status, 200);
      assert.ok(
        facilitated.data?.items.some(
          (item) =>
            item['id'] === occurrenceId && item['state'] === 'completed',
        ),
      );
      const classroom = await loadClassroomConnect(
        sdkOptions,
        IDS.organization,
      );
      assert.ok(
        classroom.items.some(
          (item) => item.id === occurrenceId && item.state === 'completed',
        ),
      );
      assert.ok(!classroom.active.some((item) => item.runId === runId));
      const duties = await client.GET('/api/v1/supervision-assignments', {
        params: { query: { limit: 10 } },
      });
      assert.equal(duties.response.status, 200);
      assert.ok(
        duties.data?.items.some(
          (item) => item['blockId'] === blockId && item['releasedAt'] !== null,
        ),
      );

      await signIn('outsider');
      assert.equal(
        (
          await client.POST('/api/v1/class-sessions/{occurrenceId}/open', {
            params: { path: { occurrenceId } },
            body: { runId: 'f3000000-0000-4000-8000-000000000024' },
          })
        ).response.status,
        404,
      );

      await signIn('staff-a', true);
      const futureStart = new Date(Date.now() + 2 * 3600_000).toISOString();
      const futureEnd = new Date(Date.now() + 3 * 3600_000).toISOString();
      const futureId = 'f3000000-0000-4000-8000-000000000025';
      const futureEvent = 'f3000000-0000-4000-8000-000000000026';
      assert.equal(
        (
          await client.POST('/api/v1/classes/{classId}/sessions', {
            params: { path: { classId: ready.lab.classId } },
            body: {
              occurrenceId: futureId,
              eventId: futureEvent,
              calendarId: IDS.calendar,
              title: 'Reschedule journey',
              startsAt: futureStart,
              endsAt: futureEnd,
            },
          })
        ).response.status,
        200,
      );
      assert.equal(
        (
          await client.POST(
            '/api/v1/class-sessions/{occurrenceId}/room-reservations',
            {
              params: { path: { occurrenceId: futureId } },
              body: {
                spaceId: ready.spaceId,
                reservationId: 'f3000000-0000-4000-8000-000000000027',
              },
            },
          )
        ).response.status,
        200,
      );
      const conflictId = 'f3000000-0000-4000-8000-000000000028';
      // The same teacher has both classes, so this one names the clash.
      const clash = await client.GET(
        '/api/v1/classes/{classId}/schedule-check',
        {
          params: {
            path: { classId: ready.conflict.classId },
            query: { startsAt: futureStart, endsAt: futureEnd },
          },
        },
      );
      assert.equal(clash.data?.clashes[0]?.title, 'Reschedule journey');
      const conflicting = (acceptedClashes: string[]) =>
        client.POST('/api/v1/classes/{classId}/sessions', {
          params: { path: { classId: ready.conflict.classId } },
          body: {
            occurrenceId: conflictId,
            eventId: 'f3000000-0000-4000-8000-000000000029',
            calendarId: IDS.calendar,
            title: 'Room conflict journey',
            startsAt: futureStart,
            endsAt: futureEnd,
            acceptedClashes,
          },
        });
      assert.equal((await conflicting([])).response.status, 409);
      assert.equal(
        (await conflicting(clash.data?.clashes.map((item) => item.key) ?? []))
          .response.status,
        200,
      );
      assert.equal(
        (
          await client.POST(
            '/api/v1/class-sessions/{occurrenceId}/room-reservations',
            {
              params: { path: { occurrenceId: conflictId } },
              body: {
                spaceId: ready.spaceId,
                reservationId: 'f3000000-0000-4000-8000-00000000002a',
              },
            },
          )
        ).response.status,
        409,
      );
      const movedStart = new Date(Date.now() + 4 * 3600_000).toISOString();
      const movedEnd = new Date(Date.now() + 5 * 3600_000).toISOString();
      assert.equal(
        (
          await client.POST(
            '/api/v1/class-sessions/{occurrenceId}/reschedule',
            {
              params: { path: { occurrenceId: futureId } },
              body: {
                expectedStart: futureStart,
                expectedEnd: futureEnd,
                startsAt: movedStart,
                endsAt: movedEnd,
              },
            },
          )
        ).response.status,
        200,
      );
      const cancelBody = { expectedStart: movedStart, expectedEnd: movedEnd };
      assert.equal(
        (
          await client.POST('/api/v1/class-sessions/{occurrenceId}/cancel', {
            params: { path: { occurrenceId: futureId } },
            body: cancelBody,
          })
        ).response.status,
        200,
      );
      assert.equal(
        (
          await client.POST('/api/v1/class-sessions/{occurrenceId}/cancel', {
            params: { path: { occurrenceId: futureId } },
            body: cancelBody,
          })
        ).response.status,
        200,
      );
      assert.equal(
        (
          await client.POST('/api/v1/classes/{classId}/sessions', {
            params: { path: { classId: ready.selfPaced.classId } },
            body: {
              occurrenceId: 'f3000000-0000-4000-8000-00000000002b',
              eventId: 'f3000000-0000-4000-8000-00000000002c',
              calendarId: IDS.calendar,
              title: 'Must not schedule',
              startsAt: movedStart,
              endsAt: movedEnd,
            },
          })
        ).response.status,
        422,
      );

      // Learning hours: a teacher takes attendance, but only the site's leader
      // or the organization's manager confirms the time.
      const hoursPath =
        '/api/v1/class-sessions/{occurrenceId}/learning-hours' as const;
      const hoursParams = { path: { occurrenceId } };
      const hoursList = (state: 'waiting' | 'confirmed') =>
        client.GET('/api/v1/learning-hours', {
          params: { query: { operationId: IDS.operation, state } },
        });
      const readHours = () => client.GET(hoursPath, { params: hoursParams });
      const listedIn = async (state: 'waiting' | 'confirmed') =>
        (await hoursList(state)).data?.items.find(
          (item) => item.occurrenceId === occurrenceId,
        );
      await signIn('staff-a', true);
      const waitingSession = await listedIn('waiting');
      assert.equal(waitingSession?.waiting, 1);
      const proposed = (await readHours()).data?.items[0];
      assert.equal(proposed?.attendanceState, 'late');
      assert.equal(proposed?.proposedMinutes, null);
      const confirmHours = (
        minutes: number,
        previousId: string | null,
        reason?: string,
      ) =>
        client.POST(hoursPath, {
          params: hoursParams,
          body: {
            entries: [
              {
                participantId,
                attendanceId: proposed?.attendanceId ?? '',
                previousId,
                minutes,
                ...(reason ? { reason } : {}),
              },
            ],
          },
        });
      // Neither the teacher, a leader of another site, nor a manager of
      // another organization may.
      const refusedHours = async () => {
        assert.equal((await readHours()).response.status, 404);
        assert.equal((await confirmHours(40, null)).response.status, 404);
      };
      const otherSite = randomUUID();
      const siteCreated = await client.POST(
        '/api/v1/organizations/{organizationId}/sites',
        {
          params: { path: { organizationId: IDS.organization } },
          body: {
            id: otherSite,
            operationId: IDS.operation,
            name: 'Second campus',
            kind: 'physical',
            timezone: 'UTC',
          },
        },
      );
      assert.equal(
        siteCreated.response.ok,
        true,
        JSON.stringify(siteCreated.error),
      );
      await signIn('teacher-a', true);
      assert.equal(await listedIn('waiting'), undefined);
      await refusedHours();
      const lead = (siteId: string) => {
        const assignmentId = randomUUID();
        return grantAndAcceptRoles(api, {
          organizationId: IDS.organization,
          operationId: IDS.operation,
          grantor: 'staff-a',
          grantee: 'teacher-a',
          personId: IDS.teacher,
          grants: [
            {
              assignmentId,
              roleCode: 'site_leader',
              scopeKind: 'site',
              scopeId: siteId,
            },
          ],
        });
      };
      await lead(otherSite);
      await signIn('teacher-a', true);
      assert.equal(await listedIn('waiting'), undefined);
      await refusedHours();
      await signIn('outsider');
      assert.notEqual((await hoursList('waiting')).response.status, 200);
      await refusedHours();

      // A leader whose only role here is at the site has no operation of their
      // own, and still finds its sessions.
      const siteOnly = randomUUID();
      await grantAndAcceptRoles(api, {
        organizationId: IDS.organization,
        grantor: 'staff-a',
        grantee: 'outsider',
        personId: IDS.outsider,
        grants: [
          {
            assignmentId: siteOnly,
            roleCode: 'site_leader',
            scopeKind: 'site',
            scopeId: IDS.site,
          },
        ],
      });
      const atSite = { 'x-becomuna-organization': IDS.organization };
      const theirs = await client.GET('/api/v1/learning-hours', {
        headers: atSite,
        params: { query: { state: 'waiting' } },
      });
      assert.ok(
        theirs.data?.items.some((item) => item.occurrenceId === occurrenceId),
        JSON.stringify(theirs.error),
      );
      const theirRoster = await client.GET(hoursPath, {
        headers: atSite,
        params: hoursParams,
      });
      assert.equal(theirRoster.response.status, 200);

      // The leader of this site confirms; the same decision again adds nothing,
      // a change needs a reason, and a stale one is refused.
      await lead(IDS.site);
      await signIn('teacher-a', true);
      const confirmedHours = await confirmHours(40, null);
      assert.equal(
        confirmedHours.response.status,
        200,
        JSON.stringify(confirmedHours.error),
      );
      assert.equal(confirmedHours.data?.decisions, 1);
      assert.equal((await confirmHours(40, null)).data?.decisions, 0);
      const firstTime = (await readHours()).data?.items[0];
      assert.equal(firstTime?.minutes, 40);
      assert.equal(firstTime?.waiting, false);
      assert.equal(
        (await confirmHours(45, firstTime?.timeId ?? null)).response.status,
        422,
      );
      assert.equal(
        (await confirmHours(45, null, 'Stayed on')).response.status,
        409,
      );
      assert.equal(
        (await confirmHours(45, firstTime?.timeId ?? null, 'Stayed on')).data
          ?.decisions,
        1,
      );
      assert.equal((await listedIn('confirmed'))?.confirmedMinutes, 45);
      assert.equal(await listedIn('waiting'), undefined);
      const secondTime = (await readHours()).data?.items[0];
      assert.equal(secondTime?.note, 'Stayed on');
      assert.equal(
        (await confirmHours(0, secondTime?.timeId ?? null, 'Entered in error'))
          .data?.decisions,
        1,
      );
      assert.equal(
        adminRead(
          DATABASE,
          `SELECT string_agg(minutes::integer || ':' || decision || ':' || is_current, ',' ORDER BY verified_at)
             FROM verified_learning_time WHERE enrollment_id='${IDS.enrollment}'
              AND class_enrollment_id='${ready.lab.classEnrollmentId}'`,
        ),
        '40:verified:false,45:verified:false,0:voided:true',
      );
    } finally {
      await api.close();
      provider.close();
    }
  },
);

void test(
  'checkOutRoomPresence records onsite departure over HTTP',
  disposableRun,
  async () => {
    const api = await startDisposableApi({
      database: DATABASE,
    });
    const { client } = api;
    const signIn = async (subject: string, workspace = false) => {
      await api.signIn(subject);
      api.selectOrganization(workspace ? IDS.organization : undefined);
    };

    const occurrenceId = 'f4000000-0000-4000-8000-000000000007';
    const eventId = 'f4000000-0000-4000-8000-000000000002';
    const reservationId = 'f4000000-0000-4000-8000-000000000008';
    const blockId = 'f4000000-0000-4000-8000-000000000001';
    const primaryId = 'f4000000-0000-4000-8000-000000000003';
    const presenceId = 'f4000000-0000-4000-8000-000000000004';

    try {
      const ready = await prepareDelivery(api, PLACE);
      await signIn('staff-a', true);
      const start = new Date(Date.now() + LEAD).toISOString();
      const end = new Date(Date.now() + 60 * 60_000).toISOString();
      const scheduled = await client.POST(
        '/api/v1/classes/{classId}/sessions',
        {
          params: { path: { classId: ready.lab.classId } },
          body: {
            occurrenceId,
            eventId,
            calendarId: IDS.calendar,
            title: 'Presence checkout HTTP journey',
            startsAt: start,
            endsAt: end,
          },
        },
      );
      assert.equal(
        scheduled.response.status,
        200,
        JSON.stringify(scheduled.error),
      );
      const reserved = await client.POST(
        '/api/v1/class-sessions/{occurrenceId}/room-reservations',
        {
          params: { path: { occurrenceId } },
          body: { spaceId: ready.spaceId, reservationId },
        },
      );
      assert.equal(
        reserved.response.status,
        200,
        JSON.stringify(reserved.error),
      );
      const supervisionBlock = await client.POST('/api/v1/supervision-blocks', {
        body: { blockId, eventId, spaceId: ready.spaceId },
      });
      assert.equal(
        supervisionBlock.response.status,
        200,
        JSON.stringify(supervisionBlock.error),
      );
      assert.equal(
        (
          await client.POST(
            '/api/v1/supervision-blocks/{blockId}/staff-assignments',
            {
              params: { path: { blockId } },
              body: {
                assignmentId: ready.teacherPlacementId,
                personId: IDS.teacher,
                supervisionStaffId: primaryId,
                role: 'primary',
              },
            },
          )
        ).response.status,
        200,
      );
      await signIn('teacher-a', true);
      await starts(start);
      assert.equal(
        (
          await client.POST(
            '/api/v1/supervision-assignments/{supervisionStaffId}/duty',
            {
              params: { path: { supervisionStaffId: primaryId } },
              body: {
                eventId: 'f4000000-0000-4000-8000-000000000005',
                requestId: 'f4000000-0000-4000-8000-000000000006',
                action: 'check_in',
              },
            },
          )
        ).response.status,
        200,
      );
      // The facilitator console reads the room, block and staff with the
      // same rules the supervision commands enforce.
      const supervision = await client.GET(
        '/api/v1/class-sessions/{occurrenceId}/supervision',
        { params: { path: { occurrenceId } } },
      );
      assert.equal(
        supervision.response.status,
        200,
        JSON.stringify(supervision.error),
      );
      assert.equal(supervision.data?.eventId, eventId);
      assert.equal(supervision.data?.room?.spaceId, ready.spaceId);
      assert.equal(supervision.data?.blockId, blockId);
      // Running the room is the teacher's; arranging who runs it is the office's.
      assert.equal(supervision.data?.canManage, false);
      const blockStaff = await client.GET(
        '/api/v1/supervision-blocks/{blockId}/staff',
        { params: { path: { blockId }, query: { limit: 99 } } },
      );
      assert.equal(
        blockStaff.response.status,
        200,
        JSON.stringify(blockStaff.error),
      );
      assert.deepEqual(
        blockStaff.data?.items.map((row) => ({
          id: row.supervisionStaffId,
          person: row.personId,
          role: row.role,
          duty: row.dutyState,
          released: row.releasedAt,
          mine: row.isActor,
        })),
        [
          {
            id: primaryId,
            person: IDS.teacher,
            role: 'primary',
            duty: 'check_in',
            released: null,
            mine: true,
          },
        ],
      );
      const candidates = await client.GET(
        '/api/v1/supervision-blocks/{blockId}/staff-candidates',
        { params: { path: { blockId }, query: { limit: 99 } } },
      );
      assert.equal(
        candidates.response.status,
        200,
        JSON.stringify(candidates.error),
      );
      assert.ok(
        !candidates.data?.items.some((row) => row.personId === IDS.teacher),
        'a person already holding an unreleased place is not a candidate',
      );
      const rosterBeforeCheckIn = await client.GET(
        '/api/v1/supervision-blocks/{blockId}/presence/roster',
        { params: { path: { blockId } } },
      );
      assert.equal(
        rosterBeforeCheckIn.response.status,
        200,
        JSON.stringify(rosterBeforeCheckIn.error),
      );
      const eligibleRow = rosterBeforeCheckIn.data?.items.find(
        (row) => row.enrollmentId === IDS.enrollment,
      );
      assert.ok(
        eligibleRow,
        'roster must list active Class enrollees before the run opens',
      );
      assert.equal(eligibleRow.onSite, false);
      assert.equal(eligibleRow.presenceId, null);
      const checkedIn = await client.POST(
        '/api/v1/supervision-blocks/{blockId}/presence/check-in',
        {
          params: { path: { blockId } },
          body: { enrollmentId: IDS.enrollment, presenceId },
        },
      );
      assert.equal(checkedIn.response.status, 200);
      assert.equal(checkedIn.data?.state, 'present');
      const roster = await client.GET(
        '/api/v1/supervision-blocks/{blockId}/presence/roster',
        { params: { path: { blockId }, query: { limit: 99 } } },
      );
      assert.equal(roster.response.status, 200, JSON.stringify(roster.error));
      const rosterRow = roster.data?.items.find(
        (row) => row.enrollmentId === IDS.enrollment,
      );
      assert.ok(rosterRow?.onSite);
      assert.equal(rosterRow?.presenceId, presenceId);
      // With no recorded birth date the learner is not a verified adult: the
      // roster requires release, and direct check-out is refused.
      assert.equal(rosterRow?.departure, 'release_required');
      const refusedCheckOut = await client.POST(
        '/api/v1/supervision-blocks/{blockId}/presence/check-out',
        {
          params: { path: { blockId } },
          body: { enrollmentId: IDS.enrollment, presenceId },
        },
      );
      assert.equal(refusedCheckOut.response.status, 422);
      assert.equal(
        adminPsql(
          DATABASE,
          `SELECT departed_at IS NULL FROM physical_presence WHERE id='${presenceId}'`,
        ).trim(),
        't',
      );
      const profileId = randomUUID();
      /** The office records a birth date, counted on the school's own clock. */
      const setBirthDate = async (yearsAgo: number, extraDays: number) => {
        const [year = 0, month = 1, date = 1] = new Intl.DateTimeFormat(
          'en-CA',
          { timeZone: 'America/Los_Angeles' },
        )
          .format(new Date())
          .split('-')
          .map(Number);
        await signIn('staff-a', true);
        const recorded = await client.PUT(
          '/api/v1/organizations/{organizationId}/operations/{operationId}/profiles/{profileId}',
          {
            params: {
              path: {
                organizationId: IDS.organization,
                operationId: IDS.operation,
                profileId,
              },
            },
            body: {
              personId: IDS.learner,
              displayName: 'Ada Learner',
              birthDate: new Date(
                Date.UTC(year - yearsAgo, month - 1, date + extraDays),
              )
                .toISOString()
                .slice(0, 10),
            },
          },
        );
        assert.ok(recorded.response.ok, JSON.stringify(recorded.error));
        await signIn('teacher-a', true);
      };
      // A learner who is 18 on the session's local date leaves on their own.
      await setBirthDate(18, 0);
      const adultRoster = await client.GET(
        '/api/v1/supervision-blocks/{blockId}/presence/roster',
        { params: { path: { blockId }, query: { limit: 99 } } },
      );
      assert.equal(
        adultRoster.data?.items.find(
          (row) => row.enrollmentId === IDS.enrollment,
        )?.departure,
        'self',
      );
      const adultCollectors = await client.GET(
        '/api/v1/room-presence/{presenceId}/release-collectors',
        { params: { path: { presenceId } } },
      );
      assert.equal(
        adultCollectors.response.status,
        200,
        JSON.stringify(adultCollectors.error),
      );
      assert.deepEqual(adultCollectors.data?.items, []);
      const checkedOut = await client.POST(
        '/api/v1/supervision-blocks/{blockId}/presence/check-out',
        {
          params: { path: { blockId } },
          body: { enrollmentId: IDS.enrollment, presenceId },
        },
      );
      assert.equal(
        checkedOut.response.status,
        200,
        JSON.stringify(checkedOut.error),
      );
      assert.deepEqual(checkedOut.data, {
        presenceId,
        blockId,
        enrollmentId: IDS.enrollment,
        state: 'departed',
      });
      const replay = await client.POST(
        '/api/v1/supervision-blocks/{blockId}/presence/check-out',
        {
          params: { path: { blockId } },
          body: { enrollmentId: IDS.enrollment, presenceId },
        },
      );
      assert.equal(replay.response.status, 200);
      assert.deepEqual(replay.data, checkedOut.data);
      const departedRoster = await client.GET(
        '/api/v1/supervision-blocks/{blockId}/presence/roster',
        { params: { path: { blockId } } },
      );
      assert.equal(departedRoster.response.status, 200);
      const departedRow = departedRoster.data?.items.find(
        (row) => row.enrollmentId === IDS.enrollment,
      );
      // The roster keeps the departed presence so the departure is visible.
      assert.equal(departedRow?.onSite, false);
      assert.equal(departedRow?.presenceId, presenceId);

      // Adults may leave voluntarily: a minor still in the room keeps the
      // primary on duty, while an adult does not. The eighteenth birthday is
      // evaluated on the session calendar's local date.
      const returnId = 'f4000000-0000-4000-8000-000000000010';
      const returned = await client.POST(
        '/api/v1/supervision-blocks/{blockId}/presence/check-in',
        {
          params: { path: { blockId } },
          body: { enrollmentId: IDS.enrollment, presenceId: returnId },
        },
      );
      assert.equal(
        returned.response.status,
        200,
        JSON.stringify(returned.error),
      );
      const leaveDuty = (suffix: string) =>
        client.POST(
          '/api/v1/supervision-assignments/{supervisionStaffId}/duty',
          {
            params: { path: { supervisionStaffId: primaryId } },
            body: {
              eventId: `f4000000-0000-4000-8000-0000000000${suffix}`,
              requestId: `f4000000-0000-4000-8000-0000000001${suffix}`,
              action: 'check_out',
            },
          },
        );
      await setBirthDate(18, 1);
      const minorPresent = await leaveDuty('11');
      assert.equal(minorPresent.response.status, 422);
      await setBirthDate(18, 0);
      const adultPresent = await leaveDuty('12');
      assert.equal(
        adultPresent.response.status,
        200,
        JSON.stringify(adultPresent.error),
      );
      assert.equal(
        adminPsql(
          DATABASE,
          `SELECT (SELECT departed_at IS NULL FROM physical_presence WHERE id='${returnId}')
             || '|' || (SELECT released_at IS NOT NULL FROM supervision_staff WHERE id='${primaryId}')
             || '|' || (SELECT count(*) FROM pickup_events WHERE presence_id='${returnId}')`,
        ).trim(),
        'true|true|0',
      );

      await signIn('outsider');
      const denied = await client.POST(
        '/api/v1/supervision-blocks/{blockId}/presence/check-out',
        {
          params: { path: { blockId } },
          body: {
            enrollmentId: IDS.enrollment,
            presenceId: 'f4000000-0000-4000-8000-000000000099',
          },
        },
      );
      assert.equal(denied.response.status, 404);
      // An actor outside the supervising staff sees no roster rows, not
      // another tenant's learners.
      const deniedRoster = await client.GET(
        '/api/v1/supervision-blocks/{blockId}/presence/roster',
        { params: { path: { blockId } } },
      );
      const deniedSupervision = await client.GET(
        '/api/v1/class-sessions/{occurrenceId}/supervision',
        { params: { path: { occurrenceId } } },
      );
      assert.equal(deniedSupervision.response.status, 404);
      for (const path of [
        '/api/v1/supervision-blocks/{blockId}/staff',
        '/api/v1/supervision-blocks/{blockId}/staff-candidates',
      ] as const) {
        const denied = await client.GET(path, {
          params: { path: { blockId } },
        });
        assert.ok(
          denied.response.status === 404 ||
            (denied.response.status === 200 && denied.data?.items.length === 0),
          `${path} leaked: ${denied.response.status}`,
        );
      }
      assert.ok(
        deniedRoster.response.status === 404 ||
          (deniedRoster.response.status === 200 &&
            deniedRoster.data?.items.length === 0),
        `roster leaked: ${deniedRoster.response.status}`,
      );
    } finally {
      await api.close();
    }
  },
);
