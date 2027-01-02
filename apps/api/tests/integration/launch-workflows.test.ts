import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, createHmac, randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import {
  becomunaError,
  createBecomunaClient,
} from '../../../../packages/sdk/src/index.js';
import {
  RUNTIME_PASSWORD,
  adminPsql,
  disposableRun,
  startDisposableApi,
} from './support/disposable-api.js';
import {
  accountMailbox,
  approveLaunch,
  foundSite,
  giveOrganizationRole,
  platformOperator,
  recordAdult,
} from './support/builders.js';
import {
  WEBHOOK_PATH,
  openPaymentWorker,
  signedPaymentEvent,
  signedRefundEvent,
  stripeDouble,
} from './support/stripe.js';
import type { DomainProvider } from '../../src/modules/launch/domain-provider.js';
import { createDatabase } from '../../src/foundation/database.js';
import { createAbandonedUploadRepository } from '../../src/modules/files/maintenance-repository.js';
import { reconcileAbandonedUploads } from '../../src/modules/files/reconciliation.js';
import { createR2Storage } from '../../src/modules/files/storage.js';

const DATABASE = 'becomuna_test_ws06';

const IDS = {
  organization: 'f1000000-0000-4000-8000-000000000001',
  otherOrganization: 'f1000000-0000-4000-8000-000000000002',
  site: 'f1000000-0000-4000-8000-000000000004',
  otherSite: 'f1000000-0000-4000-8000-000000000005',
  operation: 'f1000000-0000-4000-8000-000000000006',
  otherOperation: 'f1000000-0000-4000-8000-000000000007',
  deployment: 'f1000000-0000-4000-8000-000000000010',
  class: 'f1000000-0000-4000-8000-000000000030',
  teacher: 'f1000000-0000-4000-8000-000000000021',
  staff: 'f1000000-0000-4000-8000-000000000026',
  outsider: 'f1000000-0000-4000-8000-000000000027',
  interestCalendarEvent: 'f5000000-0000-4000-8000-000000000004',
  audienceConsentScope: 'f5000000-0000-4000-8000-000000000005',
  audienceConsent: 'f5000000-0000-4000-8000-000000000007',
} as const;

function value<T extends object>(
  item: T | undefined,
  key: keyof T,
): Exclude<T[keyof T], undefined> {
  const result = item?.[key];
  if (result === undefined) {
    throw new Error(`Missing ${String(key)} on ${JSON.stringify(item)}`);
  }
  return result as Exclude<T[keyof T], undefined>;
}

function text(
  row: { [key: string]: unknown } | undefined,
  key: string,
): string {
  const result = row?.[key];
  if (typeof result !== 'string' && typeof result !== 'number') {
    throw new Error(`Missing ${key} on ${JSON.stringify(row)}`);
  }
  return String(result);
}

function scalar(sql: string): string {
  return adminPsql(DATABASE, sql).trim();
}

async function listen(server: Server): Promise<number> {
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Test server did not bind a TCP port.');
  }
  return address.port;
}

void test('API-E2E-08 WS06 minimum launch journey', disposableRun, async () => {
  const evidenceBytes = Buffer.from('PLAT-03 institutional evidence');
  const evidenceDigest = createHash('sha256')
    .update(evidenceBytes)
    .digest('hex');
  const mediaBytes = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',
    'base64',
  );
  const mediaDigest = createHash('sha256').update(mediaBytes).digest('hex');
  let providerBytes = evidenceBytes;
  let providerType = 'application/pdf';
  const fileStorage = createR2Storage(
    {
      accountId: 'a'.repeat(32),
      bucket: 'test-private',
      accessKeyId: 'test-key',
      secretAccessKey: 'test-secret',
      namespace: 'isolated-test',
    },
    () =>
      Promise.resolve(
        new Response(new Uint8Array(providerBytes), {
          headers: {
            'Content-Length': String(providerBytes.length),
            'Content-Type': providerType,
          },
        }),
      ),
  );
  let domainAnswer: 'pending' | 'active' | 'failed' = 'pending';
  const domainReceipt = (hostname: string) =>
    domainAnswer === 'failed'
      ? Promise.reject(new Error('Domain provider outcome unconfirmed'))
      : Promise.resolve({
          provider: 'synthetic',
          reference: 'synthetic-hostname',
          hostname,
          hostnameStatus: domainAnswer,
          certificateStatus: domainAnswer,
        });
  const domainProvider: DomainProvider = {
    name: 'synthetic',
    target: 'sites.platform.example',
    ensure: domainReceipt,
    provision: domainReceipt,
    inspect: (_reference, hostname) => domainReceipt(hostname),
  };
  const mailbox = accountMailbox();
  const stripe = stripeDouble();
  let paymentWorker: ReturnType<typeof openPaymentWorker> | undefined;
  const api = await startDisposableApi({
    database: DATABASE,
    poolMax: 2,
    app: (disposable) => {
      paymentWorker = openPaymentWorker(disposable, stripe);
      return {
        ...mailbox.options,
        paymentProvider: paymentWorker.provider,
        paymentWebhookTarget: paymentWorker.webhookTarget,
        domainProvider,
        siteAddressDomain: 'platform.example',
        fileStorage,
        fileScanner: {
          scan: (object) =>
            Promise.resolve({
              provider: 'fixture-scanner',
              reference: 'fixture-evidence-receipt',
              sha256: object.sha256,
              verdict: 'clean',
            }),
        },
      };
    },
  });
  const { client } = api;
  const credentials = api.credentials;
  const app = api.app;
  const signIn = (subject: string, organizationId?: string) =>
    api.signIn(subject, organizationId);
  // Labelled prerequisites, each a state no operation reaches yet: a community
  // event that is not already an interest event, and a person's consent to
  // audience follow-up (see missingOperations in the test inventory).
  adminPsql(
    DATABASE,
    `INSERT INTO calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state)
         VALUES('${IDS.interestCalendarEvent}',
           'f1000000-0000-4000-8000-000000000040',
           'Synthetic Harbor interest event','community_event',
           now() + interval '10 days',now() + interval '10 days 1 hour','scheduled');
       INSERT INTO consent_scopes(id,controller_id,purpose,policy_version)
         VALUES('${IDS.audienceConsentScope}','${IDS.organization}',
           'interest','2026-ws06');
       INSERT INTO consents(
         id,subject_id,actor_id,purpose,policy_revision,decision,recorded_at,
         is_current,consent_scope_id
       ) VALUES(
         '${IDS.audienceConsent}','${IDS.outsider}','${IDS.outsider}',
         'interest','2026-ws06','granted',now(),true,'${IDS.audienceConsentScope}'
       );`,
  );
  const harborHeaders = {
    'X-Becomuna-Organization': IDS.organization,
  };

  try {
    const deniedLaunchCount = scalar('SELECT count(*) FROM launch_workflows');
    await signIn('teacher-a');
    const sameTenantDenial = await client.POST(
      '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/launches',
      {
        params: {
          path: {
            organizationId: IDS.organization,
            operationId: IDS.operation,
            siteId: IDS.site,
          },
        },
        headers: harborHeaders,
        body: { idempotencyKey: 'ws06-denied-same-tenant' },
      },
    );
    assert.ok([403, 404].includes(sameTenantDenial.response.status));
    assert.equal(
      scalar('SELECT count(*) FROM launch_workflows'),
      deniedLaunchCount,
    );

    await signIn('outsider');
    const otherTenantDenial = await client.POST(
      '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/launches',
      {
        params: {
          path: {
            organizationId: IDS.organization,
            operationId: IDS.operation,
            siteId: IDS.site,
          },
        },
        headers: harborHeaders,
        body: { idempotencyKey: 'ws06-denied-other-tenant' },
      },
    );
    assert.ok([403, 404].includes(otherTenantDenial.response.status));
    assert.equal(
      scalar('SELECT count(*) FROM launch_workflows'),
      deniedLaunchCount,
    );

    const authorizedSession = await signIn('staff-a');
    assert.equal(authorizedSession?.personId, IDS.staff);
    const path = {
      organizationId: IDS.organization,
      operationId: IDS.operation,
      siteId: IDS.site,
    };

    const launch = await client.POST(
      '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/launches',
      {
        params: { path },
        headers: harborHeaders,
        body: { idempotencyKey: 'ws06-launch-primary' },
      },
    );
    assert.equal(launch.response.status, 200);
    const launchId = text(launch.data, 'id');
    assert.equal(text(launch.data, 'state'), 'draft');
    const launchReplay = await client.POST(
      '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/launches',
      {
        params: { path },
        headers: harborHeaders,
        body: { idempotencyKey: 'ws06-launch-primary' },
      },
    );
    assert.equal(launchReplay.response.status, 200);
    assert.equal(text(launchReplay.data, 'id'), launchId);
    assert.equal(scalar('SELECT count(*) FROM launch_workflows'), '1');

    const prerequisite = await client.POST(
      '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/launches/{launchId}/tasks',
      {
        params: { path: { ...path, launchId } },
        headers: harborHeaders,
        body: {
          title: 'Establish facility evidence',
          idempotencyKey: 'ws06-task-prerequisite',
        },
      },
    );
    assert.equal(
      prerequisite.response.status,
      200,
      JSON.stringify(prerequisite.error),
    );
    const prerequisiteId = text(prerequisite.data, 'id');
    const dependent = await client.POST(
      '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/launches/{launchId}/tasks',
      {
        params: { path: { ...path, launchId } },
        headers: harborHeaders,
        body: {
          title: 'Approve opening readiness',
          idempotencyKey: 'ws06-task-dependent',
        },
      },
    );
    assert.equal(dependent.response.status, 200);
    const dependentId = text(dependent.data, 'id');
    assert.notEqual(dependentId, prerequisiteId);

    const assignment = await client.PUT(
      '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/launches/{launchId}/tasks/{taskId}/assignee',
      {
        params: { path: { ...path, launchId, taskId: prerequisiteId } },
        headers: harborHeaders,
        body: {
          assigneeId: IDS.staff,
          expectedAssigneeId: null,
        },
      },
    );
    assert.equal(assignment.response.status, 200);
    assert.equal(text(assignment.data, 'assigneeId'), IDS.staff);

    const dependency = await client.POST(
      '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/launches/{launchId}/tasks/{taskId}/dependencies',
      {
        params: { path: { ...path, launchId, taskId: dependentId } },
        headers: harborHeaders,
        body: {
          prerequisiteId,
          idempotencyKey: 'ws06-task-dependency',
        },
      },
    );
    assert.equal(dependency.response.status, 200);
    assert.equal(text(dependency.data, 'taskId'), dependentId);
    assert.equal(text(dependency.data, 'prerequisiteId'), prerequisiteId);

    const blockedReadiness = await client.GET(
      '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/launches/{launchId}/readiness',
      {
        params: { path: { ...path, launchId } },
        headers: harborHeaders,
      },
    );
    assert.equal(blockedReadiness.response.status, 200);
    assert.equal(value(blockedReadiness.data, 'totalTasks'), 2);
    assert.equal(value(blockedReadiness.data, 'completedTasks'), 0);
    assert.equal(value(blockedReadiness.data, 'blockedTasks'), 1);
    assert.equal(value(blockedReadiness.data, 'nextTaskId'), prerequisiteId);

    const blockedCompletion = await client.POST(
      '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/launches/{launchId}/tasks/{taskId}/completion',
      {
        params: { path: { ...path, launchId, taskId: dependentId } },
        headers: harborHeaders,
      },
    );
    assert.equal(blockedCompletion.response.status, 422);
    assert.equal(
      scalar(`SELECT state FROM work_tasks WHERE id='${dependentId}'`),
      'pending',
    );

    const completedPrerequisite = await client.POST(
      '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/launches/{launchId}/tasks/{taskId}/completion',
      {
        params: { path: { ...path, launchId, taskId: prerequisiteId } },
        headers: harborHeaders,
      },
    );
    assert.equal(completedPrerequisite.response.status, 200);
    assert.equal(text(completedPrerequisite.data, 'state'), 'completed');
    const completedDependent = await client.POST(
      '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/launches/{launchId}/tasks/{taskId}/completion',
      {
        params: { path: { ...path, launchId, taskId: dependentId } },
        headers: harborHeaders,
      },
    );
    assert.equal(completedDependent.response.status, 200);
    assert.equal(text(completedDependent.data, 'state'), 'completed');

    const ready = await client.GET(
      '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/launches/{launchId}/readiness',
      {
        params: { path: { ...path, launchId } },
        headers: harborHeaders,
      },
    );
    assert.equal(value(ready.data, 'totalTasks'), 2);
    assert.equal(value(ready.data, 'completedTasks'), 2);
    assert.equal(value(ready.data, 'blockedTasks'), 0);
    assert.equal(value(ready.data, 'nextTaskId'), null);
    const taskHistory = await client.GET(
      '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/launches/{launchId}/task-history',
      {
        params: { path: { ...path, launchId }, query: { limit: 20 } },
        headers: harborHeaders,
      },
    );
    assert.equal(taskHistory.response.status, 200);
    const persistedHistory: unknown = JSON.parse(
      scalar(`SELECT COALESCE(jsonb_agg(jsonb_build_object(
          'id', e.id, 'taskId', e.object_id, 'action', e.action,
          'actorId', e.actor_id, 'details', e.details
        ) ORDER BY e.id), '[]'::jsonb)
        FROM audit_events e
        WHERE e.object_type='work_task'
          AND e.object_id IN ('${prerequisiteId}','${dependentId}')`),
    );
    const history = taskHistory.data?.items ?? [];
    assert.equal(history.length, 6);
    assert.equal(taskHistory.data?.nextCursor, null);
    assert.deepEqual(
      history.map(({ id, taskId, action, actorId, details }) => ({
        id,
        taskId,
        action,
        actorId,
        details,
      })),
      persistedHistory,
    );
    assert.ok(history.every((item) => item.actorId === IDS.staff));
    const expectedHistory = [
      {
        taskId: prerequisiteId,
        action: 'launch_task.created',
        details: {
          launchId,
          title: 'Establish facility evidence',
          state: 'pending',
        },
      },
      {
        taskId: dependentId,
        action: 'launch_task.created',
        details: {
          launchId,
          title: 'Approve opening readiness',
          state: 'pending',
        },
      },
      {
        taskId: prerequisiteId,
        action: 'launch_task.assignee_changed',
        details: { previousAssigneeId: null, assigneeId: IDS.staff },
      },
      {
        taskId: dependentId,
        action: 'launch_task_dependency.created',
        details: {
          dependencyId: text(dependency.data, 'id'),
          prerequisiteId,
        },
      },
      ...[prerequisiteId, dependentId].map((taskId) => ({
        taskId,
        action: 'launch_task.completed',
        details: { previousState: 'pending', state: 'completed' },
      })),
    ];
    for (const expected of expectedHistory) {
      const matches = history.filter(
        (item) =>
          item.taskId === expected.taskId && item.action === expected.action,
      );
      assert.equal(matches.length, 1);
      assert.deepEqual(matches[0]?.details, expected.details);
    }

    const historyPath =
      '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/launches/{launchId}/task-history';
    const pagedHistory: typeof history = [];
    let cursor: string | undefined;
    for (let page = 0; page < 3; page += 1) {
      const result = await client.GET(historyPath, {
        params: {
          path: { ...path, launchId },
          query: { limit: 2, ...(cursor ? { cursor } : {}) },
        },
        headers: harborHeaders,
      });
      assert.equal(result.response.status, 200);
      assert.equal(result.data?.items.length, 2);
      pagedHistory.push(...(result.data?.items ?? []));
      cursor = result.data?.nextCursor ?? undefined;
      assert.equal(Boolean(cursor), page < 2);
    }
    assert.deepEqual(pagedHistory, history);

    await signIn('teacher-a');
    const unrelatedHistory = await client.GET(historyPath, {
      params: { path: { ...path, launchId } },
      headers: harborHeaders,
    });
    assert.ok([403, 404].includes(unrelatedHistory.response.status));
    await signIn('outsider');
    const foreignHistory = await client.GET(historyPath, {
      params: { path: { ...path, launchId } },
      headers: harborHeaders,
    });
    assert.ok([403, 404].includes(foreignHistory.response.status));
    await signIn('staff-a');

    const overview = await client.GET(
      '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/launches/{launchId}/overview',
      {
        params: { path: { ...path, launchId } },
        headers: harborHeaders,
      },
    );
    assert.equal(overview.response.status, 200);
    assert.equal(overview.data?.id, launchId);
    assert.equal(typeof overview.data?.stages.open.ready, 'boolean');

    // PLAT-03 institutional evidence through the canonical SDK.
    const uploadBody = {
      operationId: IDS.operation,
      contentType: 'application/pdf',
      size: evidenceBytes.length,
      sha256: evidenceDigest,
      idempotencyKey: 'ws06-evidence-upload',
    };
    const begun = await client.POST('/api/v1/files/uploads', {
      headers: harborHeaders,
      body: uploadBody,
    });
    assert.equal(begun.response.status, 200, JSON.stringify(begun.error));
    const uploadId = text(begun.data, 'uploadId');
    const uploadParams = { path: { operationId: IDS.operation, uploadId } };
    const completed = await client.POST(
      '/api/v1/operations/{operationId}/files/uploads/{uploadId}/complete',
      { params: uploadParams, headers: harborHeaders },
    );
    assert.equal(completed.response.status, 200);
    assert.equal(completed.data?.assetId, null);
    const activated = await client.POST(
      '/api/v1/operations/{operationId}/files/uploads/{uploadId}/activate',
      { params: uploadParams, headers: harborHeaders },
    );
    assert.equal(activated.response.status, 200);
    assert.equal(activated.data?.assetId, uploadId);
    const documentBody = {
      uploadId,
      title: 'Uploaded facility evidence',
      expectedRevision: 0,
      idempotencyKey: 'ws06-uploaded-document',
    };
    const documentParams = { path: { operationId: IDS.operation } };
    const document = await client.POST(
      '/api/v1/operations/{operationId}/files/documents/versions',
      {
        params: documentParams,
        headers: harborHeaders,
        body: documentBody,
      },
    );
    assert.equal(document.response.status, 200, JSON.stringify(document.error));
    const uploadedVersionId = text(document.data, 'versionId');
    const uploadedDocumentId = text(document.data, 'documentId');
    assert.equal(document.data?.revision, 1);
    const documentReplay = await client.POST(
      '/api/v1/operations/{operationId}/files/documents/versions',
      {
        params: documentParams,
        headers: harborHeaders,
        body: documentBody,
      },
    );
    assert.equal(documentReplay.response.status, 200);
    assert.deepEqual(documentReplay.data, document.data);
    // The uploader reads what the next version of the document needs.
    const ownDocument = () =>
      client.GET(
        '/api/v1/operations/{operationId}/files/documents/versions/{versionId}',
        {
          params: {
            path: { operationId: IDS.operation, versionId: uploadedVersionId },
          },
          headers: harborHeaders,
        },
      );
    const readable = await ownDocument();
    assert.equal(readable.response.status, 200, JSON.stringify(readable.error));
    assert.deepEqual(readable.data, {
      documentId: uploadedDocumentId,
      title: 'Uploaded facility evidence',
      revision: 1,
    });
    await signIn('outsider');
    const foreignRead = await ownDocument();
    assert.ok([403, 404].includes(foreignRead.response.status));
    const foreignDocument = await client.POST(
      '/api/v1/operations/{operationId}/files/documents/versions',
      {
        params: documentParams,
        headers: harborHeaders,
        body: documentBody,
      },
    );
    assert.ok([403, 404].includes(foreignDocument.response.status));
    await signIn('staff-a');

    const requirement = await client.POST(
      '/api/v1/organizations/{organizationId}/requirements',
      {
        params: { path: { organizationId: IDS.organization } },
        headers: harborHeaders,
        body: {
          code: 'facility_safety',
          title: 'Facility safety',
          criterion: 'A current facility review and usable evidence exist.',
          idempotencyKey: 'ws06-facility-requirement',
        },
      },
    );
    assert.equal(requirement.response.status, 200);
    const requirementVersionId = text(requirement.data, 'versionId');
    const evaluation = await client.POST(
      '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/requirements/{versionId}/evaluations',
      {
        params: { path: { ...path, versionId: requirementVersionId } },
        headers: harborHeaders,
        body: {
          state: 'satisfied',
          documentVersionIds: [uploadedVersionId],
          idempotencyKey: 'ws06-facility-evaluation',
        },
      },
    );
    assert.equal(evaluation.response.status, 200);
    const evaluationId = text(evaluation.data, 'id');
    const evaluationReplay = await client.POST(
      '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/requirements/{versionId}/evaluations',
      {
        params: { path: { ...path, versionId: requirementVersionId } },
        headers: harborHeaders,
        body: {
          state: 'satisfied',
          documentVersionIds: [uploadedVersionId],
          idempotencyKey: 'ws06-facility-evaluation',
        },
      },
    );
    assert.equal(evaluationReplay.response.status, 200);
    assert.equal(text(evaluationReplay.data, 'id'), evaluationId);

    const evaluationRead = await client.GET(
      '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/requirements/{versionId}/evaluations',
      {
        params: { path: { ...path, versionId: requirementVersionId } },
        headers: harborHeaders,
      },
    );
    assert.equal(evaluationRead.response.status, 200);
    assert.equal(evaluationRead.data?.items.length, 1);

    const qualification = await client.POST(
      '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/qualifications',
      {
        params: { path },
        headers: harborHeaders,
        body: {
          code: 'community_launch',
          title: 'Community launch qualification',
          purpose: 'base',
          surveyVersionId: null,
          requirementVersionIds: [requirementVersionId],
          idempotencyKey: 'ws06-launch-qualification',
        },
      },
    );
    assert.equal(qualification.response.status, 200);
    const qualificationVersionId = text(qualification.data, 'versionId');
    const qualificationRequirementId = scalar(
      `SELECT id FROM qualification_requirements
         WHERE qualification_version_id='${qualificationVersionId}'`,
    );
    assert.match(qualificationRequirementId, /^[0-9a-f-]{36}$/i);

    const application = await client.POST(
      '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/qualification-applications',
      {
        params: { path },
        headers: harborHeaders,
        body: {
          versionId: qualificationVersionId,
          responseId: null,
          deploymentId: null,
          previousApplicationId: null,
          idempotencyKey: 'ws06-launch-application',
        },
      },
    );
    assert.equal(application.response.status, 200);
    const applicationId = text(application.data, 'id');
    const submission = await client.POST(
      '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/qualification-applications/{applicationId}/submission',
      {
        params: { path: { ...path, applicationId } },
        headers: harborHeaders,
      },
    );
    assert.equal(submission.response.status, 200);
    assert.equal(text(submission.data, 'state'), 'submitted');

    const evidenceRequest = await client.POST(
      '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/qualification-applications/{applicationId}/evidence-requests',
      {
        params: { path: { ...path, applicationId } },
        headers: harborHeaders,
        body: {
          requirementId: qualificationRequirementId,
          dueAt: null,
          idempotencyKey: 'ws06-qualification-evidence-request',
        },
      },
    );
    assert.equal(evidenceRequest.response.status, 200);
    const evidenceRequestId = text(evidenceRequest.data, 'id');
    const evidence = await client.POST(
      '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/qualification-evidence-requests/{requestId}/evidence',
      {
        params: { path: { ...path, requestId: evidenceRequestId } },
        headers: harborHeaders,
        body: {
          evaluationId,
          documentVersionId: null,
          idempotencyKey: 'ws06-qualification-evidence',
        },
      },
    );
    assert.equal(evidence.response.status, 200);
    const evidenceId = text(evidence.data, 'id');
    const uploadedEvidence = await client.POST(
      '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/qualification-evidence-requests/{requestId}/evidence',
      {
        params: { path: { ...path, requestId: evidenceRequestId } },
        headers: harborHeaders,
        body: {
          evaluationId: null,
          documentVersionId: uploadedVersionId,
          idempotencyKey: 'ws06-uploaded-qualification-evidence',
        },
      },
    );
    assert.equal(uploadedEvidence.response.status, 200);
    const uploadedEvidenceId = text(uploadedEvidence.data, 'id');

    const conditional = await client.POST(
      '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/qualification-applications/{applicationId}/decision',
      {
        params: { path: { ...path, applicationId } },
        headers: harborHeaders,
        body: {
          decision: 'conditional',
          conditions: { review: 'annual' },
          conditionRequirementIds: [qualificationRequirementId],
          validTo: null,
          evidenceIds: [evidenceId],
          supersedesId: null,
          idempotencyKey: 'ws06-conditional-decision',
        },
      },
    );
    assert.equal(conditional.response.status, 200);
    const conditionalId = text(conditional.data, 'id');
    assert.deepEqual(
      JSON.parse(
        scalar(
          `SELECT conditions FROM qualification_decisions WHERE id='${conditionalId}'`,
        ),
      ),
      { review: 'annual' },
    );
    assert.equal(value(conditional.data, 'isCurrent'), true);
    const authorizationsBeforeConditional = scalar(
      `SELECT count(*) FROM operating_authorizations
         WHERE qualification_decision_id='${conditionalId}'`,
    );
    const deniedAuthorization = await client.POST(
      '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/operating-authorizations',
      {
        params: { path },
        headers: harborHeaders,
        body: {
          jurisdictionId: null,
          kind: 'facility',
          deploymentId: null,
          qualificationDecisionId: conditionalId,
          validTo: null,
          idempotencyKey: 'ws06-conditional-authorization',
        },
      },
    );
    assert.equal(deniedAuthorization.response.status, 422);
    assert.equal(
      scalar(
        `SELECT count(*) FROM operating_authorizations
           WHERE qualification_decision_id='${conditionalId}'`,
      ),
      authorizationsBeforeConditional,
    );

    const approved = await client.POST(
      '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/qualification-applications/{applicationId}/decision',
      {
        params: { path: { ...path, applicationId } },
        headers: harborHeaders,
        body: {
          decision: 'approved',
          conditions: {},
          conditionRequirementIds: [],
          validTo: null,
          evidenceIds: [evidenceId],
          supersedesId: conditionalId,
          idempotencyKey: 'ws06-approved-decision',
        },
      },
    );
    assert.equal(approved.response.status, 200);
    const approvedDecisionId = text(approved.data, 'id');
    const authorization = await client.POST(
      '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/operating-authorizations',
      {
        params: { path },
        headers: harborHeaders,
        body: {
          jurisdictionId: null,
          kind: 'program',
          deploymentId: IDS.deployment,
          qualificationDecisionId: approvedDecisionId,
          validTo: null,
          idempotencyKey: 'ws06-operating-authorization',
        },
      },
    );
    assert.equal(authorization.response.status, 200);
    const authorizationId = text(authorization.data, 'id');
    assert.equal(text(authorization.data, 'state'), 'approved');

    // Native institution delivery across real HTTP transaction boundaries:
    // base qualification -> institutional authorization -> local offering ->
    // deployment -> class -> curriculum adoption -> noncredit enrollment.
    // No direct inserts of authorization, offering, class, or enrollment.
    const localAuthorization = await client.POST(
      '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/operating-authorizations',
      {
        params: { path },
        headers: harborHeaders,
        body: {
          jurisdictionId: null,
          kind: 'institutional',
          deploymentId: null,
          qualificationDecisionId: approvedDecisionId,
          validTo: null,
          idempotencyKey: 'ws06-local-delivery-authorization',
        },
      },
    );
    assert.equal(localAuthorization.response.status, 200);
    const localAuthorizationId = text(localAuthorization.data, 'id');
    const localOffering = await client.POST('/api/v1/offerings/publications', {
      headers: harborHeaders,
      body: {
        operationId: IDS.operation,
        programTitle: 'Local learning delivery',
        offeringTitle: 'Community practice',
        description: 'Institution-managed noncredit delivery.',
        revision: 1,
        creditEligible: false,
        idempotencyKey: 'ws06-local-delivery-offering',
      },
    });
    assert.equal(localOffering.response.status, 200);
    const localOfferingVersionId = text(
      localOffering.data,
      'offeringVersionId',
    );
    const localDeployment = await client.POST('/api/v1/deployments', {
      headers: harborHeaders,
      body: {
        operationId: IDS.operation,
        offeringVersionId: localOfferingVersionId,
        name: 'Community practice delivery',
        startsAt: new Date(Date.now() - 60_000).toISOString(),
        endsAt: new Date(Date.now() + 86_400_000).toISOString(),
        idempotencyKey: 'ws06-local-delivery-deployment',
      },
    });
    assert.equal(
      localDeployment.response.status,
      200,
      JSON.stringify(localDeployment.error),
    );
    // Nobody names the approval; the site's own is found and not used up.
    assert.equal(
      text(localDeployment.data, 'authorizationId'),
      localAuthorizationId,
    );
    const localDeploymentId = text(localDeployment.data, 'deploymentId');
    const localClass = await client.POST('/api/v1/classes', {
      headers: harborHeaders,
      body: {
        deploymentId: localDeploymentId,
        title: 'Community practice class',
        deliveryMode: 'self_paced',
        capacity: 10,
        startsAt: null,
        endsAt: null,
        sessionCount: 0,
        idempotencyKey: 'ws06-local-delivery-class',
      },
    });
    assert.equal(localClass.response.status, 200);
    const localClassId = text(localClass.data, 'classId');
    const localDraft = await client.POST('/api/v1/curriculum/drafts', {
      headers: harborHeaders,
      body: {
        operationId: IDS.operation,
        title: 'Community practice curriculum',
        code: 'WS06-LOCAL-PRACTICE',
        revision: 1,
        units: [
          {
            title: 'Practice',
            lessons: [
              {
                title: 'Independent practice',
                activities: [{ title: 'Reflection', kind: 'practice' }],
              },
            ],
          },
        ],
        idempotencyKey: 'ws06-local-delivery-curriculum',
      },
    });
    assert.equal(localDraft.response.status, 200);
    const localCourseVersionId = text(localDraft.data, 'courseVersionId');
    const localReview = await client.POST('/api/v1/curriculum/reviews', {
      headers: harborHeaders,
      body: {
        operationId: IDS.operation,
        courseVersionId: localCourseVersionId,
        decision: 'approved',
        idempotencyKey: 'ws06-local-delivery-review',
      },
    });
    assert.equal(localReview.response.status, 200);
    const localPublication = await client.POST(
      '/api/v1/curriculum/publications',
      {
        headers: harborHeaders,
        body: {
          operationId: IDS.operation,
          courseVersionId: localCourseVersionId,
          idempotencyKey: 'ws06-local-delivery-publish',
        },
      },
    );
    assert.equal(localPublication.response.status, 200);
    const localAdoption = await client.POST(
      '/api/v1/classes/{classId}/curriculum-adoptions',
      {
        params: { path: { classId: localClassId } },
        headers: harborHeaders,
        body: {
          courseVersionId: localCourseVersionId,
          idempotencyKey: 'ws06-local-delivery-adopt',
        },
      },
    );
    assert.equal(localAdoption.response.status, 200);
    const localRegistration = await client.POST(
      '/api/v1/classes/{classId}/registration',
      {
        params: { path: { classId: localClassId } },
        headers: harborHeaders,
        body: {
          open: true,
          audience: 'open',
          idempotencyKey: 'ws06-local-delivery-registration',
        },
      },
    );
    assert.equal(localRegistration.response.status, 200);
    await signIn('outsider');
    const beforeEnrollmentCurriculum = await client.GET(
      '/api/v1/classes/{classId}/curriculum',
      { params: { path: { classId: localClassId } } },
    );
    assert.equal(beforeEnrollmentCurriculum.response.status, 404);
    const beforeEnrollmentActivities = await client.GET(
      '/api/v1/classes/{classId}/curriculum/activities',
      { params: { path: { classId: localClassId } } },
    );
    assert.equal(beforeEnrollmentActivities.response.status, 404);
    const localEnrollment = await client.POST('/api/v1/class-enrollments', {
      body: {
        personId: IDS.outsider,
        classId: localClassId,
        creditMode: 'noncredit',
        idempotencyKey: 'ws06-local-delivery-enrollment',
      },
    });
    assert.equal(
      localEnrollment.response.status,
      200,
      JSON.stringify(localEnrollment.error),
    );
    const localEnrollmentId = text(localEnrollment.data, 'classEnrollmentId');
    const localLearning = await client.GET(
      '/api/v1/classes/{classId}/curriculum',
      { params: { path: { classId: localClassId } } },
    );
    assert.equal(localLearning.response.status, 200);
    assert.deepEqual(localLearning.data, {
      classId: localClassId,
      courseVersionId: localCourseVersionId,
      courseTitle: 'Community practice curriculum',
      language: 'en',
      adoptionId: text(localAdoption.data, 'adoptionId'),
      classAdoptionId: text(localAdoption.data, 'classAdoptionId'),
      pinned: true,
      withdrawn: false,
    });
    const localActivities = await client.GET(
      '/api/v1/classes/{classId}/curriculum/activities',
      { params: { path: { classId: localClassId } } },
    );
    assert.equal(localActivities.response.status, 200);
    assert.equal(localActivities.data?.nextCursor, null);
    const activities = localActivities.data?.items ?? [];
    assert.equal(activities.length, 1);
    assert.deepEqual(
      activities.map((activity) => ({
        title: activity.title,
        kind: activity.kind,
        lessonTitle: activity.lessonTitle,
        unitTitle: activity.unitTitle,
        completedAt: activity.completedAt,
      })),
      [
        {
          title: 'Reflection',
          kind: 'practice',
          lessonTitle: 'Independent practice',
          unitTitle: 'Practice',
          completedAt: null,
        },
      ],
    );
    assert.equal(
      scalar(
        `SELECT
             (SELECT count(*) FROM operating_authorizations WHERE id='${localAuthorizationId}' AND deployment_id IS NULL AND qualification_decision_id='${approvedDecisionId}' AND state='approved') || '|' ||
             (SELECT count(*) FROM deployments WHERE id='${localDeploymentId}' AND offering_version_id='${localOfferingVersionId}') || '|' ||
             (SELECT count(*) FROM class_curriculum_adoptions cca JOIN course_adoptions ca ON ca.id=cca.adoption_id WHERE cca.class_id='${localClassId}' AND ca.course_version_id='${localCourseVersionId}') || '|' ||
             (SELECT count(*) FROM class_enrollments WHERE id='${localEnrollmentId}' AND class_id='${localClassId}' AND state='active' AND credit_mode='noncredit')`,
      ),
      '1|1|1|1',
    );
    await signIn('staff-a');

    // PLAT-03 activated media is pinned at version creation, not afterward.
    providerBytes = mediaBytes;
    providerType = 'image/png';
    const mediaUpload = await client.POST('/api/v1/files/uploads', {
      headers: harborHeaders,
      body: {
        operationId: IDS.operation,
        contentType: providerType,
        size: mediaBytes.length,
        sha256: mediaDigest,
        idempotencyKey: 'ws06-site-media-upload',
      },
    });
    assert.equal(mediaUpload.response.status, 200);
    const mediaId = text(mediaUpload.data, 'uploadId');
    const mediaParams = {
      path: { operationId: IDS.operation, uploadId: mediaId },
    };
    const mediaVerified = await client.POST(
      '/api/v1/operations/{operationId}/files/uploads/{uploadId}/complete',
      { params: mediaParams, headers: harborHeaders },
    );
    assert.equal(mediaVerified.response.status, 200);
    const mediaActivated = await client.POST(
      '/api/v1/operations/{operationId}/files/uploads/{uploadId}/activate',
      { params: mediaParams, headers: harborHeaders },
    );
    assert.equal(mediaActivated.response.status, 200);
    const brandPath =
      '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/brands';
    const brandBody = {
      name: 'Harbor Launch Brand',
      tokens: {
        colors: { primary: '#123456', secondary: '#fedcba' },
        typography: { heading: 'system-ui', body: 'system-ui' },
      },
      parentVersionId: null,
      idempotencyKey: 'ws06-launch-brand',
      media: [{ uploadId: mediaId, purpose: 'logo' }],
    };
    const deniedMedia = await client.POST(brandPath, {
      params: { path },
      headers: harborHeaders,
      body: {
        ...brandBody,
        media: [{ uploadId, purpose: 'logo' }],
      },
    });
    assert.ok([403, 404].includes(deniedMedia.response.status));
    const brand = await client.POST(brandPath, {
      params: { path },
      headers: harborHeaders,
      body: brandBody,
    });
    assert.equal(brand.response.status, 200, JSON.stringify(brand.error));
    const brandReplay = await client.POST(brandPath, {
      params: { path },
      headers: harborHeaders,
      body: brandBody,
    });
    assert.deepEqual(brandReplay.data, brand.data);
    const brandConflict = await client.POST(brandPath, {
      params: { path },
      headers: harborHeaders,
      body: { ...brandBody, media: [] },
    });
    assert.equal(brandConflict.response.status, 409);
    const brandVersionId = text(brand.data, 'versionId');
    const templates = await client.GET('/api/v1/website-templates', {
      headers: harborHeaders,
    });
    assert.equal(templates.response.status, 200);
    // The original seven templates and the eleven designs 0255 seeds.
    assert.equal(templates.data?.length, 18);
    const template = templates.data?.find(
      (item) => item.code === 'community-center',
    );
    assert.ok(template);
    assert.deepEqual(
      JSON.parse(
        scalar(
          `SELECT tokens FROM brand_versions WHERE id='${brandVersionId}'`,
        ),
      ),
      brandBody.tokens,
    );
    assert.deepEqual(
      template.contract,
      JSON.parse(
        scalar(
          `SELECT contract FROM website_template_versions WHERE id='${template.versionId}'`,
        ),
      ),
    );

    const website = await client.POST(
      '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites',
      {
        params: { path },
        headers: harborHeaders,
        body: {
          name: 'Harbor Community Website',
          idempotencyKey: 'ws06-launch-website',
        },
      },
    );
    assert.equal(website.response.status, 200);
    const websiteId = text(website.data, 'id');
    // A professional's private profile is independent of institutional roles.
    await signIn('teacher-a');
    const emptyProfessional = await client.GET(
      '/api/v1/me/professional-profile',
    );
    assert.equal(emptyProfessional.response.status, 200);
    assert.equal(emptyProfessional.data?.profile, null);
    const profileBody = {
      expectedVersionId: null,
      displayName: 'Jordan Lee',
      title: 'Leadership educator',
      biography: 'Facilitates leadership development.',
      expertise: ['Leadership'],
      idempotencyKey: 'ws06-professional-profile-save',
    };
    const professional = await client.POST(
      '/api/v1/me/professional-profile/versions',
      { body: profileBody },
    );
    assert.equal(
      professional.response.status,
      200,
      JSON.stringify(professional.error),
    );
    const profileVersionId = text(professional.data, 'id');
    const profileReplay = await client.POST(
      '/api/v1/me/professional-profile/versions',
      { body: profileBody },
    );
    assert.equal(profileReplay.response.status, 200);
    assert.deepEqual(profileReplay.data, professional.data);
    const changedReplay = await client.POST(
      '/api/v1/me/professional-profile/versions',
      { body: { ...profileBody, biography: 'Changed payload' } },
    );
    assert.equal(changedReplay.response.status, 409);
    const ownProfessional = await client.GET('/api/v1/me/professional-profile');
    assert.deepEqual(ownProfessional.data?.profile, {
      id: profileVersionId,
      revision: 1,
      displayName: profileBody.displayName,
      title: profileBody.title,
      biography: profileBody.biography,
      expertise: profileBody.expertise,
    });
    const publicationGrantBody = {
      websiteId,
      profileVersionId,
      expectedConsentId: null,
      accepted: true as const,
      idempotencyKey: 'ws06-professional-publication-grant',
    };
    const profileGrant = await client.POST(
      '/api/v1/me/professional-profile/publication-grants',
      { body: publicationGrantBody },
    );
    assert.equal(
      profileGrant.response.status,
      200,
      JSON.stringify(profileGrant.error),
    );
    const professionalConsentId = text(profileGrant.data, 'id');
    const profileGrantReplay = await client.POST(
      '/api/v1/me/professional-profile/publication-grants',
      { body: publicationGrantBody },
    );
    assert.equal(profileGrantReplay.response.status, 200);
    assert.deepEqual(profileGrantReplay.data, profileGrant.data);
    assert.equal(
      scalar(
        `SELECT person_id FROM professional_profile_versions WHERE id='${profileVersionId}'`,
      ),
      IDS.teacher,
    );
    assert.equal(
      scalar(
        `SELECT profile_version_id FROM professional_profile_publication_releases
           WHERE consent_id='${professionalConsentId}'`,
      ),
      profileVersionId,
    );

    await signIn('outsider');
    const outsiderProfile = await client.GET('/api/v1/me/professional-profile');
    assert.equal(outsiderProfile.response.status, 200);
    assert.equal(outsiderProfile.data?.profile, null);
    const foreignRelease = await client.POST(
      '/api/v1/me/professional-profile/publication-grants',
      { body: publicationGrantBody },
    );
    assert.ok([403, 404].includes(foreignRelease.response.status));
    const contributorsPath =
      '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/professional-profiles';
    const foreignContributors = await client.GET(contributorsPath, {
      params: { path: { ...path, websiteId } },
      headers: harborHeaders,
    });
    assert.ok([403, 404].includes(foreignContributors.response.status));

    await signIn('staff-a');
    const contributors = await client.GET(contributorsPath, {
      params: { path: { ...path, websiteId } },
      headers: harborHeaders,
    });
    assert.equal(contributors.response.status, 200);
    const released = contributors.data?.items.find(
      (item) => item.consentId === professionalConsentId,
    );
    assert.ok(released);
    assert.equal(released.profileVersionId, profileVersionId);
    const featuredProfileSelections = [
      {
        consentId: professionalConsentId,
        profileVersionId,
        role: 'faculty',
      },
    ];
    const featuredPeople = [{ ...released.profile, role: 'faculty' }];
    const siteStoryDecision = async (granted: boolean, key: string) => {
      const recorded = await client.POST(
        '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/site-story-consent',
        {
          params: { path },
          headers: harborHeaders,
          body: { granted, idempotencyKey: key },
        },
      );
      assert.equal(recorded.response.status, 200);
      assert.equal(recorded.data?.granted, granted);
      return text(recorded.data, 'consentId');
    };
    const siteStoryConsent = await siteStoryDecision(true, 'ws06-story-grant');
    const revision = await client.POST(
      '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/revisions',
      {
        params: { path: { ...path, websiteId } },
        headers: harborHeaders,
        body: {
          templateVersionId: text(template, 'versionId'),
          brandVersionId,
          content: {
            identity: 'Harbor Community Learning',
            about: 'A welcoming learning community.',
            programs: ['Creative studios'],
            audiences: ['adults', 'older-adults', 'families'],
            contact: 'hello@harbor.example.test',
            actions: ['/apply/community'],
            featuredProfileSelections,
            siteStory: {
              title: 'A place to begin',
              consentId: siteStoryConsent,
              subjectId: IDS.staff,
            },
          },
          idempotencyKey: 'ws06-launch-website-revision',
          media: [{ uploadId: mediaId, purpose: 'hero' }],
        },
      },
    );
    assert.equal(revision.response.status, 200);
    const revisionId = text(revision.data, 'id');

    const preview = await client.POST(
      '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/revisions/{revisionId}/preview-grants',
      {
        params: { path: { ...path, websiteId, revisionId } },
        headers: harborHeaders,
        body: {
          expiresAt: new Date(Date.now() + 120_000).toISOString(),
          idempotencyKey: 'ws06-launch-preview',
        },
      },
    );
    assert.equal(preview.response.status, 200);
    const previewId = text(preview.data, 'id');
    const previewToken = text(preview.data, 'token');
    const previewRead = await client.GET('/api/v1/public/website-preview', {
      headers: { 'X-Becomuna-Preview-Token': previewToken },
    });
    assert.equal(previewRead.response.status, 200);
    assert.equal(text(previewRead.data, 'revisionId'), revisionId);
    const pinnedContent: unknown = JSON.parse(
      scalar(`SELECT content FROM website_revisions WHERE id='${revisionId}'`),
    );
    const publicContent = {
      identity: 'Harbor Community Learning',
      about: 'A welcoming learning community.',
      programs: ['Creative studios'],
      audiences: ['adults', 'older-adults', 'families'],
      contact: 'hello@harbor.example.test',
      actions: ['/apply/community'],
      siteStory: { title: 'A place to begin' },
    };
    assert.deepEqual(pinnedContent, {
      ...publicContent,
      featuredProfileSelections,
      siteStory: {
        title: 'A place to begin',
        consentId: siteStoryConsent,
        subjectId: IDS.staff,
      },
    });
    assert.deepEqual(previewRead.data?.content, {
      ...publicContent,
      featuredPeople,
    });
    assert.deepEqual(previewRead.data?.templateContract, template.contract);
    assert.deepEqual(previewRead.data?.brandTokens, brandBody.tokens);
    assert.equal(previewRead.response.headers.get('cache-control'), 'no-store');
    assert.deepEqual(
      previewRead.data?.media.map(({ source, purpose, assetId }) => ({
        source,
        purpose,
        assetId,
      })),
      [
        { source: 'brand', purpose: 'logo', assetId: mediaId },
        { source: 'website', purpose: 'hero', assetId: mediaId },
      ],
    );
    for (const item of previewRead.data?.media ?? []) {
      const url = new URL(item.url);
      assert.ok(url.pathname.endsWith('/' + mediaId));
      assert.equal(
        url.searchParams.get('X-Amz-Expires'),
        String(item.expiresInSeconds),
      );
      assert.ok(item.expiresInSeconds <= 60);
      assert.equal(item.contentType, 'image/png');
      assert.equal(item.size, mediaBytes.length);
      assert.equal('sha256' in item, false);
      assert.equal('organizationId' in item, false);
    }
    const noPreviewToken = await app.inject({
      method: 'GET',
      url: '/api/v1/public/website-preview',
    });
    assert.equal(noPreviewToken.statusCode, 401);
    const wrongPreviewToken = await app.inject({
      method: 'GET',
      url: '/api/v1/public/website-preview',
      headers: { 'x-becomuna-preview-token': 'x'.repeat(64) },
    });
    assert.equal(wrongPreviewToken.statusCode, 404);
    const previewRevocation = await client.DELETE(
      '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/preview-grants/{grantId}',
      {
        params: {
          path: { ...path, websiteId, grantId: previewId },
        },
        headers: harborHeaders,
      },
    );
    assert.equal(previewRevocation.response.status, 200);
    const revokedPreview = await client.GET('/api/v1/public/website-preview', {
      headers: { 'X-Becomuna-Preview-Token': previewToken },
    });
    assert.equal(revokedPreview.response.status, 404);

    const domain = await client.POST(
      '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/domains',
      {
        params: { path: { ...path, websiteId } },
        headers: harborHeaders,
        body: {
          hostname: 'harbor-launch.example.test',
          idempotencyKey: 'ws06-launch-domain',
        },
      },
    );
    assert.equal(domain.response.status, 200);
    assert.equal(text(domain.data, 'state'), 'pending');
    assert.equal(domain.data?.connection, 'waiting');
    assert.equal(domain.data?.target, 'sites.platform.example');
    assert.equal((domain.data as { verifiedAt?: unknown })?.verifiedAt, null);
    const draftHidden = await client.GET('/api/v1/public/websites/{hostname}', {
      params: { path: { hostname: 'harbor-launch.example.test' } },
    });
    assert.equal(draftHidden.response.status, 404);

    // A site leader approves the revision they made; no second person.
    const review = await client.POST(
      '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/revisions/{revisionId}/approval',
      {
        params: { path: { ...path, websiteId, revisionId } },
        headers: harborHeaders,
        body: {
          evidenceId: uploadedVersionId,
          idempotencyKey: 'ws06-website-review',
        },
      },
    );
    assert.equal(review.response.status, 200);
    assert.equal(text(review.data, 'state'), 'approved');
    const launchPackage = await client.POST(
      '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/launch-packages',
      {
        params: { path },
        headers: harborHeaders,
        body: {
          brandVersionId,
          title: 'Harbor community introduction',
          content: {
            who: 'Families and adult learners',
            what: 'Creative learning studios',
            do: 'Attend an interest event',
            how: '/apply/community',
          },
          idempotencyKey: 'ws06-launch-package',
        },
      },
    );
    assert.equal(launchPackage.response.status, 200);
    const packageId = text(launchPackage.data, 'id');
    assert.deepEqual(
      JSON.parse(
        scalar(
          `SELECT content FROM marketing_package_releases WHERE package_id='${packageId}'`,
        ),
      ),
      {
        who: 'Families and adult learners',
        what: 'Creative learning studios',
        do: 'Attend an interest event',
        how: '/apply/community',
      },
    );
    const packageReplay = await client.POST(
      '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/launch-packages',
      {
        params: { path },
        headers: harborHeaders,
        body: {
          brandVersionId,
          title: 'Harbor community introduction',
          content: {
            who: 'Families and adult learners',
            what: 'Creative learning studios',
            do: 'Attend an interest event',
            how: '/apply/community',
          },
          idempotencyKey: 'ws06-launch-package',
        },
      },
    );
    assert.equal(packageReplay.response.status, 200);
    assert.equal(text(packageReplay.data, 'id'), packageId);

    const interestEvent = await client.POST(
      '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/interest-events',
      {
        params: { path },
        headers: harborHeaders,
        body: {
          eventId: IDS.interestCalendarEvent,
          deploymentId: IDS.deployment,
          title: 'Harbor open studio event',
          idempotencyKey: 'ws06-interest-event',
        },
      },
    );
    assert.equal(interestEvent.response.status, 200);

    const enrollmentsBeforePublication = scalar(
      'SELECT count(*) FROM enrollments',
    );
    const claimedNames = await client.POST(
      '/api/v1/organizations/{organizationId}/sites/{siteId}/route-identity',
      {
        params: {
          path: { organizationId: IDS.organization, siteId: IDS.site },
        },
        headers: harborHeaders,
        body: { organizationSlug: 'harbor-ws06', siteSlug: 'main' },
      },
    );
    assert.equal(claimedNames.response.status, 200);
    const otherWebsite = await client.POST(
      '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites',
      {
        params: { path },
        headers: harborHeaders,
        body: { name: 'Other website', idempotencyKey: 'ws06-other-website' },
      },
    );
    assert.equal(otherWebsite.response.status, 200);
    const shortAddress = await client.POST(
      '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/domains',
      {
        params: {
          path: { ...path, websiteId: text(otherWebsite.data, 'id') },
        },
        headers: harborHeaders,
        body: {
          hostname: 'Harbor-WS06.platform.example',
          idempotencyKey: 'ws06-short-address',
        },
      },
    );
    assert.equal(shortAddress.response.status, 200);
    assert.equal(shortAddress.data?.hostname, 'harbor-ws06.platform.example');
    // The default address needs no provider.
    assert.equal(shortAddress.data?.connection, 'ready');
    const publication = await client.POST(
      '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/revisions/{revisionId}/publication',
      {
        params: { path: { ...path, websiteId, revisionId } },
        headers: harborHeaders,
        body: { idempotencyKey: 'ws06-website-publication' },
      },
    );
    assert.equal(publication.response.status, 200);
    const publicationId = text(publication.data, 'id');
    // It is not made from a template, so it is given no default address.
    const defaultAddress = async () => {
      const read = await client.GET(
        '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/address',
        {
          params: { path: { ...path, websiteId } },
          headers: harborHeaders,
        },
      );
      assert.equal(read.response.status, 200);
      return read.data?.siteAddress;
    };
    assert.equal(await defaultAddress(), null);
    const publicationReplay = await client.POST(
      '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/revisions/{revisionId}/publication',
      {
        params: { path: { ...path, websiteId, revisionId } },
        headers: harborHeaders,
        body: { idempotencyKey: 'ws06-website-publication' },
      },
    );
    assert.equal(publicationReplay.response.status, 200);
    assert.equal(text(publicationReplay.data, 'id'), publicationId);
    assert.equal(await defaultAddress(), null);
    assert.equal(
      scalar('SELECT count(*) FROM enrollments'),
      enrollmentsBeforePublication,
    );

    const publicWebsite = await client.GET(
      '/api/v1/public/websites/{hostname}',
      {
        params: { path: { hostname: 'harbor-launch.example.test' } },
      },
    );
    assert.equal(publicWebsite.response.status, 404);
    assert.equal(publicWebsite.error?.code, 'not_found');

    // Publishing gives the website an address on Becomuna, with no DNS, and
    // anybody can open it.
    const address = await client.GET(
      '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/address',
      {
        params: { path: { ...path, websiteId } },
        headers: harborHeaders,
      },
    );
    assert.equal(address.response.status, 200);
    assert.equal(address.data?.state, 'live');
    const includedAddress = address.data?.address ?? '';
    assert.match(includedAddress, /^[a-z0-9-]+--[a-z0-9-]+$/);
    const visited = await createBecomunaClient({
      baseUrl: api.baseUrl,
    }).GET('/api/v1/public/websites/{hostname}', {
      params: { path: { hostname: includedAddress } },
    });
    assert.equal(visited.response.status, 200);
    assert.equal(visited.data?.revisionId, revisionId);

    // The site's own domain opens once the provider confirms it. The provider
    // here is synthetic; no DNS is read.
    const domainPath =
      '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/domains';
    const checkDomain = (hostname: string, idempotencyKey: string) =>
      client.POST(domainPath, {
        params: { path: { ...path, websiteId } },
        headers: harborHeaders,
        body: { hostname, idempotencyKey },
      });
    domainAnswer = 'failed';
    const unanswered = await checkDomain(
      'harbor-launch.example.test',
      'ws06-domain-unanswered',
    );
    assert.equal(unanswered.data?.connection, 'unconfirmed');
    assert.equal(unanswered.data?.state, 'pending');
    domainAnswer = 'active';
    const connected = await checkDomain(
      'harbor-launch.example.test',
      'ws06-domain-connected',
    );
    assert.equal(connected.data?.connection, 'ready');
    assert.equal(connected.data?.state, 'active');
    const platformName = await checkDomain(
      'www.platform.example',
      'ws06-domain-platform',
    );
    assert.equal(platformName.response.status, 422);
    const siteDomains = await client.GET(domainPath, {
      params: { path: { ...path, websiteId } },
      headers: harborHeaders,
    });
    assert.equal(siteDomains.data?.target, 'sites.platform.example');
    assert.deepEqual(
      siteDomains.data?.items.map((item) => [item.hostname, item.state]),
      [['harbor-launch.example.test', 'active']],
    );
    // A site gets only its own names, and only one no other website holds.
    domainAnswer = 'failed';
    const ownAddress = await checkDomain(
      'harbor-ws06--main.platform.example',
      'ws06-default-address',
    );
    assert.equal(ownAddress.data?.connection, 'ready');
    assert.equal(ownAddress.data?.state, 'active');
    const heldAddress = await checkDomain(
      'harbor-ws06.platform.example',
      'ws06-held-address',
    );
    assert.equal(heldAddress.response.status, 409);
    for (const name of ['another-school', 'harbor-ws06--other', 'dev', 'a.b']) {
      const refused = await checkDomain(
        name + '.platform.example',
        'ws06-default-address-' + name.replace('.', '-'),
      );
      assert.equal(refused.response.status, 422, name);
    }
    domainAnswer = 'active';
    // Both addresses stay closed: only a website made from a template opens at
    // a school's own address. The address on Becomuna still shows its facts.
    assert.equal(await defaultAddress(), null);
    for (const hostname of [
      'harbor-ws06--main.platform.example',
      'harbor-launch.example.test',
    ]) {
      const closed = await client.GET('/api/v1/public/websites/{hostname}', {
        params: { path: { hostname } },
      });
      assert.equal(closed.response.status, 404, hostname);
    }
    // A page on the site's own domain may read the public website, and no
    // other route.
    const crossSite = await app.inject({
      method: 'GET',
      url: `/api/v1/public/websites/${includedAddress}`,
      headers: { origin: 'https://harbor-launch.example.test' },
    });
    assert.equal(crossSite.statusCode, 200);
    assert.equal(crossSite.headers['access-control-allow-origin'], '*');
    const crossSiteApp = await app.inject({
      method: 'GET',
      url: '/api/v1/session',
      headers: { origin: 'https://harbor-launch.example.test' },
    });
    assert.equal(
      crossSiteApp.headers['access-control-allow-origin'],
      undefined,
    );
    const publishedMedia = await client.GET(
      '/api/v1/public/websites/{hostname}',
      { params: { path: { hostname: includedAddress } } },
    );
    assert.equal(publishedMedia.response.status, 200);
    assert.equal(
      publishedMedia.response.headers.get('cache-control'),
      'no-store',
    );
    assert.equal(publishedMedia.data?.revisionId, revisionId);
    assert.deepEqual(publishedMedia.data?.content, {
      ...publicContent,
      featuredPeople,
    });
    assert.deepEqual(publishedMedia.data?.templateContract, template.contract);
    assert.deepEqual(publishedMedia.data?.brandTokens, brandBody.tokens);
    // Public offering contract: only the bound operation's announced
    // deployments are disclosed.
    const harborDeployment = 'f1000000-0000-4000-8000-000000000010';
    const fieldsDeployment = 'f1000000-0000-4000-8000-000000000011';
    const fieldsHeaders = { 'X-Becomuna-Organization': IDS.otherOrganization };
    const setRegistration = async (open: boolean) => {
      for (const [subject, classId, headers] of [
        ['teacher-b', 'f1000000-0000-4000-8000-000000000032', fieldsHeaders],
        ['staff-a', 'f1000000-0000-4000-8000-000000000031', harborHeaders],
      ] as const) {
        await signIn(subject);
        const changed = await client.POST(
          '/api/v1/classes/{classId}/registration',
          {
            params: { path: { classId } },
            headers,
            body: {
              open,
              audience: 'open',
              idempotencyKey: `ws06-offering-window-${open ? 'open' : 'close'}`,
            },
          },
        );
        assert.equal(changed.response.status, 200);
      }
    };
    await setRegistration(true);
    const publicOfferings = await client.GET(
      '/api/v1/public/websites/{hostname}/offerings',
      { params: { path: { hostname: includedAddress } } },
    );
    const unknownOfferings = await client.GET(
      '/api/v1/public/websites/{hostname}/offerings',
      { params: { path: { hostname: 'unknown-launch.example.test' } } },
    );
    // Offering dates follow the owner organization's time zone.
    const saveZone = async (timezone: string) =>
      (
        await client.PUT('/api/v1/organizations/{organizationId}/settings', {
          params: { path: { organizationId: IDS.organization } },
          headers: harborHeaders,
          body: {
            id: randomUUID(),
            email: 'office@harbor.example.test',
            timezone,
          },
        })
      ).response.status;
    assert.equal(await saveZone('Mars/Base'), 422);
    assert.equal(await saveZone('America/Phoenix'), 200);
    const zonedOfferings = await client.GET(
      '/api/v1/public/websites/{hostname}/offerings',
      { params: { path: { hostname: includedAddress } } },
    );
    assert.equal(zonedOfferings.data?.timeZone, 'America/Phoenix');
    await setRegistration(false);
    // A program stays on the website after registration closes, and says so.
    const closedOfferings = await client.GET(
      '/api/v1/public/websites/{hostname}/offerings',
      { params: { path: { hostname: includedAddress } } },
    );
    const closedEntry = closedOfferings.data?.items.find(
      (item) => item.deploymentId === harborDeployment,
    )?.entry;
    assert.equal(closedEntry?.step, 'closed');
    assert.equal(closedEntry?.label, 'See details');
    assert.ok(Date.parse(closedEntry?.closesAt ?? '') <= Date.now());
    assert.equal(publicOfferings.response.status, 200);
    assert.equal(publicOfferings.data?.timeZone, 'UTC');
    assert.equal(unknownOfferings.response.status, 404);
    const disclosed = publicOfferings.data?.items.map(
      (item) => item.deploymentId,
    );
    assert.ok(disclosed?.includes(harborDeployment));
    assert.ok(!disclosed?.includes(fieldsDeployment));
    const harborOffering = publicOfferings.data?.items.find(
      (item) => item.deploymentId === harborDeployment,
    );
    assert.equal(harborOffering?.action.path, `/discover/${harborDeployment}`);
    assert.deepEqual(harborOffering?.entry, {
      policy: null,
      step: 'register',
      label: 'Register',
      opensAt: null,
      closesAt: null,
    });
    // Registration opened by a school stays open until the school closes it.
    assert.equal(harborOffering?.registrationClosesAt, null);
    assert.deepEqual(Object.keys(harborOffering ?? {}).sort(), [
      'action',
      'creditEligible',
      'deploymentId',
      'description',
      'endsAt',
      'entry',
      'prices',
      'registrationClosesAt',
      'startsAt',
      'title',
    ]);
    // Construct events through their canonical commands, then verify the
    // anonymous website contract independently of the staff credential.
    const createWebsiteEvent = async (
      visibility: 'public' | 'members',
      publish: boolean,
    ) => {
      const eventId = randomUUID();
      const created = await client.PUT(
        '/api/v1/organization-events/{eventId}',
        {
          params: { path: { eventId } },
          headers: harborHeaders,
          body: {
            operationId: IDS.operation,
            purpose: 'community',
            visibility,
            title: `Website event ${eventId}`,
            startsAt: new Date(Date.now() + 48 * 3600000).toISOString(),
            endsAt: new Date(Date.now() + 49 * 3600000).toISOString(),
            timezone: 'UTC',
          },
        },
      );
      assert.equal(created.response.status, 200, JSON.stringify(created.error));
      assert.equal(created.data?.publicationState, 'draft');
      if (publish) {
        const publishedEvent = await client.POST(
          '/api/v1/organization-events/{eventId}/publication',
          {
            params: { path: { eventId } },
            headers: harborHeaders,
            body: { expectedRevision: 1 },
          },
        );
        assert.equal(publishedEvent.response.status, 200);
        assert.equal(publishedEvent.data?.publicationState, 'published');
      }
      return eventId;
    };
    const publishedEventId = await createWebsiteEvent('public', true);
    const draftEventId = await createWebsiteEvent('public', false);
    const membersEventId = await createWebsiteEvent('members', true);
    // Repeating organization events: each occurrence is its own draft;
    // changes and cancellation apply from one occurrence on.
    const eventSeriesId = randomUUID();
    const eventSeriesStart = new Date(
      Math.ceil((Date.now() + 72 * 3600000) / 60000) * 60000,
    );
    const eventSeriesBody = {
      operationId: IDS.operation,
      purpose: 'community' as const,
      visibility: 'members' as const,
      title: 'Weekly open house',
      startsAt: eventSeriesStart.toISOString(),
      endsAt: new Date(eventSeriesStart.getTime() + 3600000).toISOString(),
      timezone: 'UTC',
      frequency: 'weekly' as const,
      interval: 1,
      count: 3,
    };
    const eventSeries = await client.PUT(
      '/api/v1/organization-event-series/{seriesId}',
      {
        params: { path: { seriesId: eventSeriesId } },
        headers: harborHeaders,
        body: eventSeriesBody,
      },
    );
    assert.equal(
      eventSeries.response.status,
      200,
      JSON.stringify(eventSeries.error),
    );
    const eventOccurrences = eventSeries.data?.occurrences ?? [];
    assert.equal(eventOccurrences.length, 3);
    assert.equal(
      Date.parse(eventOccurrences[2]?.startsAt ?? '') -
        eventSeriesStart.getTime(),
      14 * 86400000,
    );
    const eventSeriesReplay = await client.PUT(
      '/api/v1/organization-event-series/{seriesId}',
      {
        params: { path: { seriesId: eventSeriesId } },
        headers: harborHeaders,
        body: eventSeriesBody,
      },
    );
    assert.deepEqual(eventSeriesReplay.data, eventSeries.data);
    const secondEvent = eventOccurrences[1]?.eventId ?? '';
    const eventFacts = await client.GET(
      '/api/v1/organization-events/{eventId}/series',
      { params: { path: { eventId: secondEvent } }, headers: harborHeaders },
    );
    assert.equal(eventFacts.data?.sequence, 2);
    assert.equal(eventFacts.data?.scheduledFollowing, 2);
    const secondEventStart = Date.parse(eventOccurrences[1]?.startsAt ?? '');
    const eventChange = await client.POST(
      '/api/v1/organization-events/{eventId}/series-change',
      {
        params: { path: { eventId: secondEvent } },
        headers: harborHeaders,
        body: {
          title: 'Weekly open house (evening)',
          startsAt: new Date(secondEventStart + 7200000).toISOString(),
          endsAt: new Date(secondEventStart + 7200000 + 5400000).toISOString(),
        },
      },
    );
    assert.equal(
      eventChange.response.status,
      200,
      JSON.stringify(eventChange.error),
    );
    assert.equal(eventChange.data?.changed, 2);
    const lastEvent = await client.GET(
      '/api/v1/organization-events/{eventId}',
      {
        params: { path: { eventId: eventOccurrences[2]?.eventId ?? '' } },
        headers: harborHeaders,
      },
    );
    assert.equal(lastEvent.data?.title, 'Weekly open house (evening)');
    assert.equal(
      Date.parse(lastEvent.data?.startsAt ?? '') - eventSeriesStart.getTime(),
      14 * 86400000 + 7200000,
    );
    const eventSeriesCancel = await client.POST(
      '/api/v1/organization-events/{eventId}/series-cancellation',
      { params: { path: { eventId: secondEvent } }, headers: harborHeaders },
    );
    assert.equal(eventSeriesCancel.data?.cancelled, 2);
    const firstEventAfter = await client.GET(
      '/api/v1/organization-events/{eventId}',
      {
        params: { path: { eventId: eventOccurrences[0]?.eventId ?? '' } },
        headers: harborHeaders,
      },
    );
    assert.equal(firstEventAfter.data?.state, 'scheduled');
    assert.equal(firstEventAfter.data?.title, 'Weekly open house');
    // Invitees: organizers list, search, invite and remove people taking
    // part in the operation; other people and other actors are refused.
    const ADA = 'f1000000-0000-4000-8000-000000000020';
    const inviteeName = scalar(
      `SELECT given_name FROM persons WHERE id='${ADA}'`,
    );
    const candidates = await client.GET(
      '/api/v1/organization-events/invitee-candidates',
      {
        params: {
          query: {
            operationId: IDS.operation,
            query: inviteeName.slice(0, 3),
          },
        },
        headers: harborHeaders,
      },
    );
    assert.equal(candidates.response.status, 200);
    assert.ok(
      candidates.data?.items.some((item) => item.personId === ADA),
      JSON.stringify(candidates.data),
    );
    const inviteePath = (personId: string) => ({
      params: { path: { eventId: membersEventId, personId } },
      headers: harborHeaders,
    });
    const invited = await client.PUT(
      '/api/v1/organization-events/{eventId}/invitees/{personId}',
      inviteePath(ADA),
    );
    assert.equal(invited.response.status, 200, JSON.stringify(invited.error));
    // Owen teaches at another organization.
    const outsiderInvite = await client.PUT(
      '/api/v1/organization-events/{eventId}/invitees/{personId}',
      inviteePath('f1000000-0000-4000-8000-000000000024'),
    );
    assert.ok([403, 404, 409, 422].includes(outsiderInvite.response.status));
    const inviteeList = await client.GET(
      '/api/v1/organization-events/{eventId}/invitees',
      {
        params: { path: { eventId: membersEventId } },
        headers: harborHeaders,
      },
    );
    assert.equal(inviteeList.response.status, 200);
    assert.deepEqual(
      inviteeList.data?.items.map((item) => item.personId),
      [ADA],
    );
    assert.equal(
      scalar(
        `SELECT count(*) FROM notifications WHERE person_id='${ADA}'
           AND payload->>'change'='invited'`,
      ),
      '1',
    );
    // Learners do not organize events (teachers do, through write_event).
    await signIn('learner-a');
    const teacherList = await client.GET(
      '/api/v1/organization-events/{eventId}/invitees',
      {
        params: { path: { eventId: membersEventId } },
        headers: harborHeaders,
      },
    );
    assert.ok(
      [403, 404].includes(teacherList.response.status),
      `${teacherList.response.status} ${JSON.stringify(teacherList.data ?? teacherList.error)}`,
    );
    const teacherInvite = await client.PUT(
      '/api/v1/organization-events/{eventId}/invitees/{personId}',
      inviteePath(IDS.staff),
    );
    assert.ok([403, 404].includes(teacherInvite.response.status));
    await signIn('outsider');
    const outsiderSearch = await client.GET(
      '/api/v1/organization-events/invitee-candidates',
      {
        params: {
          query: {
            operationId: IDS.operation,
            query: inviteeName.slice(0, 3),
          },
        },
        headers: { 'X-Becomuna-Organization': IDS.otherOrganization },
      },
    );
    assert.ok(
      outsiderSearch.response.status !== 200 ||
        outsiderSearch.data?.items.length === 0,
    );
    await signIn('staff-a');
    const removed = await client.DELETE(
      '/api/v1/organization-events/{eventId}/invitees/{personId}',
      inviteePath(ADA),
    );
    assert.equal(removed.response.status, 200, JSON.stringify(removed.error));
    const emptied = await client.GET(
      '/api/v1/organization-events/{eventId}/invitees',
      {
        params: { path: { eventId: membersEventId } },
        headers: harborHeaders,
      },
    );
    assert.deepEqual(emptied.data?.items, []);
    // Organizers invite anyone by email address, whatever the visibility;
    // the address does not become a person or a prospect.
    const peopleBefore = scalar(
      `SELECT (SELECT count(*) FROM persons) || '|' || (SELECT count(*) FROM prospects)`,
    );
    for (const [eventId, emailState] of [
      [membersEventId, 'queued'],
      [draftEventId, 'waiting'],
    ] as const) {
      const guest = await client.POST(
        '/api/v1/calendar-events/{eventId}/guests',
        {
          params: { path: { eventId } },
          headers: harborHeaders,
          body: { email: 'supplier@example.test' },
        },
      );
      assert.equal(guest.response.status, 200, JSON.stringify(guest.error));
      assert.equal(guest.data?.items[0]?.emailState, emailState);
    }
    assert.equal(
      scalar(
        `SELECT (SELECT count(*) FROM persons) || '|' || (SELECT count(*) FROM prospects)`,
      ),
      peopleBefore,
    );
    // Calendar subscription feed: created for the session's own person,
    // read anonymously by its secret path, unknown once turned off.
    const createdFeed = await client.POST('/api/v1/me/calendar/feed', {});
    assert.equal(
      createdFeed.response.status,
      200,
      JSON.stringify(createdFeed.error),
    );
    const feedPath = text(createdFeed.data, 'path');
    assert.match(
      feedPath,
      /^\/api\/v1\/public\/calendar-feeds\/[A-Za-z0-9_-]{43}\.ics$/,
    );
    const feedStatus = await client.GET('/api/v1/me/calendar/feed');
    assert.equal(feedStatus.data?.active, true);
    const feedResponse = await fetch(`${api.baseUrl}${feedPath}`);
    assert.equal(feedResponse.status, 200);
    assert.match(
      feedResponse.headers.get('content-type') ?? '',
      /^text\/calendar/,
    );
    assert.match(await feedResponse.text(), /^BEGIN:VCALENDAR\r\n/);
    const guessed = await fetch(
      `${api.baseUrl}/api/v1/public/calendar-feeds/${'A'.repeat(43)}.ics`,
    );
    assert.equal(guessed.status, 404);
    const replacedFeed = await client.POST('/api/v1/me/calendar/feed', {});
    assert.equal(replacedFeed.response.status, 200);
    const replaced = await fetch(`${api.baseUrl}${feedPath}`);
    assert.equal(replaced.status, 404);
    const revokedFeed = await client.DELETE('/api/v1/me/calendar/feed', {});
    assert.equal(revokedFeed.response.status, 200);
    const revoked = await fetch(
      `${api.baseUrl}${text(replacedFeed.data, 'path')}`,
    );
    assert.equal(revoked.status, 404);
    const anonymousClient = createBecomunaClient({
      baseUrl: api.baseUrl,
    });
    const eventHost = includedAddress;
    const publicEvents = await anonymousClient.GET(
      '/api/v1/public/websites/{hostname}/events',
      { params: { path: { hostname: eventHost } } },
    );
    assert.equal(publicEvents.response.status, 200);
    const publicEventIds = publicEvents.data?.items.map((item) => item.id);
    assert.ok(publicEventIds?.includes(publishedEventId));
    assert.ok(!publicEventIds?.includes(draftEventId));
    assert.ok(!publicEventIds?.includes(membersEventId));
    const unknownEvents = await anonymousClient.GET(
      '/api/v1/public/websites/{hostname}/events',
      { params: { path: { hostname: 'unknown-launch.example.test' } } },
    );
    assert.equal(unknownEvents.response.status, 404);
    const publicEvent = await anonymousClient.GET(
      '/api/v1/public/websites/{hostname}/events/{eventId}',
      {
        params: { path: { hostname: eventHost, eventId: publishedEventId } },
      },
    );
    assert.equal(publicEvent.response.status, 200);
    assert.equal(publicEvent.data?.id, publishedEventId);
    assert.deepEqual(Object.keys(publicEvent.data ?? {}).sort(), [
      'description',
      'endsAt',
      'id',
      'purpose',
      'siteName',
      'startsAt',
      'state',
      'timezone',
      'title',
    ]);
    for (const hiddenId of [draftEventId, membersEventId]) {
      const hiddenEvent = await anonymousClient.GET(
        '/api/v1/public/websites/{hostname}/events/{eventId}',
        { params: { path: { hostname: eventHost, eventId: hiddenId } } },
      );
      assert.equal(hiddenEvent.response.status, 404);
    }
    const wrongEventHost = await anonymousClient.GET(
      '/api/v1/public/websites/{hostname}/events/{eventId}',
      {
        params: {
          path: {
            hostname: 'unknown-launch.example.test',
            eventId: publishedEventId,
          },
        },
      },
    );
    assert.equal(wrongEventHost.response.status, 404);
    const cancelledEvent = await client.POST(
      '/api/v1/organization-events/{eventId}/cancellation',
      {
        params: { path: { eventId: publishedEventId } },
        headers: harborHeaders,
        body: { expectedRevision: 2 },
      },
    );
    assert.equal(cancelledEvent.response.status, 200);
    const cancelledList = await anonymousClient.GET(
      '/api/v1/public/websites/{hostname}/events',
      { params: { path: { hostname: eventHost } } },
    );
    assert.equal(cancelledList.response.status, 200);
    assert.ok(
      !cancelledList.data?.items.some((item) => item.id === publishedEventId),
    );
    const cancelledDetail = await anonymousClient.GET(
      '/api/v1/public/websites/{hostname}/events/{eventId}',
      {
        params: { path: { hostname: eventHost, eventId: publishedEventId } },
      },
    );
    assert.equal(cancelledDetail.response.status, 200);
    assert.equal(cancelledDetail.data?.state, 'cancelled');
    const publications = await client.GET(
      '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/publications',
      {
        params: { path: { ...path, websiteId } },
        headers: harborHeaders,
      },
    );
    assert.equal(publications.response.status, 200);
    const published = publications.data?.items.find(
      (item) => item.id === publicationId,
    );
    assert.ok(published);
    assert.deepEqual(published.content, pinnedContent);
    assert.deepEqual(published.templateContract, template.contract);
    assert.deepEqual(published.brandTokens, brandBody.tokens);
    assert.deepEqual(
      publishedMedia.data?.media.map(({ source, purpose, assetId }) => ({
        source,
        purpose,
        assetId,
      })),
      [
        { source: 'brand', purpose: 'logo', assetId: mediaId },
        { source: 'website', purpose: 'hero', assetId: mediaId },
      ],
    );
    const anonymousWebsite = await app.inject({
      method: 'GET',
      url: `/api/v1/public/websites/${includedAddress}`,
    });
    assert.equal(anonymousWebsite.statusCode, 200);
    // Exercise the institutional publication acceptance probe over real HTTP
    // against the same disposable API, without using staff credentials.
    const probe = async (hostname: string, expectedWebsiteId: string) => {
      const child = spawn(
        process.execPath,
        [
          'scripts/check-institution-publication.mjs',
          api.baseUrl,
          hostname,
          expectedWebsiteId,
        ],
        {
          cwd: fileURLToPath(new URL('../../../../', import.meta.url)),
          stdio: ['ignore', 'pipe', 'pipe'],
        },
      );
      let stdout = '';
      let stderr = '';
      child.stdout.on('data', (chunk: Buffer) => {
        stdout += chunk.toString();
      });
      child.stderr.on('data', (chunk: Buffer) => {
        stderr += chunk.toString();
      });
      const code = await new Promise<number | null>((resolve, reject) => {
        child.once('error', reject);
        child.once('close', resolve);
      });
      return { code, stdout, stderr };
    };
    // The success case is in website-template-install.test.ts.
    const untemplated = await probe('harbor-launch.example.test', websiteId);
    assert.notEqual(untemplated.code, 0);
    assert.match(untemplated.stderr, /No accessible publication/);
    const unknownHost = await probe(
      'unknown-publication.example.test',
      websiteId,
    );
    assert.notEqual(unknownHost.code, 0);
    assert.match(unknownHost.stderr, /No accessible publication/);
    assert.equal(unknownHost.stdout, '');

    // Self-service withdrawal must remove the profile without changing the
    // historical website revision or unrelated site-story consent.
    await signIn('teacher-a');
    const revokeBody = {
      idempotencyKey: 'ws06-professional-publication-withdrawal',
    };
    const revokeParams = { path: { consentId: professionalConsentId } };
    const revokeProfile = await client.POST(
      '/api/v1/me/professional-profile/publication-grants/{consentId}/revocation',
      { params: revokeParams, body: revokeBody },
    );
    assert.equal(revokeProfile.response.status, 200);
    const revokeProfileReplay = await client.POST(
      '/api/v1/me/professional-profile/publication-grants/{consentId}/revocation',
      { params: revokeParams, body: revokeBody },
    );
    assert.equal(revokeProfileReplay.response.status, 200);
    assert.deepEqual(revokeProfileReplay.data, revokeProfile.data);
    const afterProfessionalWithdrawal = await client.GET(
      '/api/v1/public/websites/{hostname}',
      { params: { path: { hostname: includedAddress } } },
    );
    assert.equal(afterProfessionalWithdrawal.response.status, 200);
    assert.deepEqual(afterProfessionalWithdrawal.data?.content, publicContent);
    assert.equal(
      scalar(
        `SELECT decision FROM consents WHERE supersedes_id='${professionalConsentId}'
           AND is_current`,
      ),
      'revoked',
    );
    await signIn('staff-a');
    const afterReleaseWithdrawal = await client.GET(contributorsPath, {
      params: { path: { ...path, websiteId } },
      headers: harborHeaders,
    });
    assert.equal(afterReleaseWithdrawal.response.status, 200);
    assert.ok(
      !afterReleaseWithdrawal.data?.items.some(
        (item) => item.consentId === professionalConsentId,
      ),
    );

    // Withdrawal must affect the next public read without rewriting history.
    await siteStoryDecision(false, 'ws06-story-withdrawal');
    const afterConsentWithdrawal = await client.GET(
      '/api/v1/public/websites/{hostname}',
      { params: { path: { hostname: includedAddress } } },
    );
    assert.equal(afterConsentWithdrawal.response.status, 200);
    assert.equal(
      'siteStory' in (afterConsentWithdrawal.data?.content ?? {}),
      false,
    );
    assert.equal(
      afterConsentWithdrawal.data?.content['identity'],
      publicContent.identity,
    );
    assert.deepEqual(
      JSON.parse(
        scalar(
          `SELECT content FROM website_revisions WHERE id='${revisionId}'`,
        ),
      ),
      pinnedContent,
    );

    const websiteForm = await client.POST(
      '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/forms',
      {
        params: { path: { ...path, websiteId } },
        headers: harborHeaders,
        body: {
          kind: 'interest',
          configuration: {
            fields: ['name', 'email', 'audience', 'interest'],
          },
          consentText:
            'I agree to use this interest response for site launch follow-up.',
          idempotencyKey: 'ws06-interest-form',
        },
      },
    );
    assert.equal(websiteForm.response.status, 200);
    const formVersionId = text(websiteForm.data, 'versionId');
    assert.deepEqual(
      JSON.parse(
        scalar(
          `SELECT configuration FROM website_form_versions WHERE id='${formVersionId}'`,
        ),
      ),
      { fields: ['name', 'email', 'audience', 'interest'] },
    );
    // Signing up for a public event is what makes someone a prospect.
    const signupEventId = await createWebsiteEvent('public', true);
    await signIn('outsider');
    const eventSignup = await client.POST(
      '/api/v1/organization-events/{eventId}/registration',
      { params: { path: { eventId: signupEventId } } },
    );
    assert.equal(eventSignup.response.status, 200);
    await signIn('staff-a');
    const prospects = await client.GET(
      '/api/v1/organizations/{organizationId}/prospects',
      {
        params: { path: { organizationId: IDS.organization } },
        headers: harborHeaders,
      },
    );
    const prospectId = text(
      prospects.data?.items.find((item) => item.personId === IDS.outsider),
      'id',
    );
    const deniedCapture = await client.POST(
      '/api/v1/public/website-forms/{formId}/versions/{versionId}/submissions',
      {
        params: {
          path: {
            formId: text(websiteForm.data, 'id'),
            versionId: text(websiteForm.data, 'versionId'),
          },
        },
        body: {
          prospectId,
          consentId: '00000000-0000-4000-8000-000000000000',
          response: { audience: 'older-adults' },
          idempotencyKey: 'ws06-denied-interest-capture',
        },
      },
    );
    assert.equal(deniedCapture.response.status, 422);
    assert.equal(scalar('SELECT count(*) FROM website_form_submissions'), '0');
    const capture = await client.POST(
      '/api/v1/public/website-forms/{formId}/versions/{versionId}/submissions',
      {
        params: {
          path: {
            formId: text(websiteForm.data, 'id'),
            versionId: text(websiteForm.data, 'versionId'),
          },
        },
        body: {
          prospectId,
          consentId: IDS.audienceConsent,
          response: { audience: 'older-adults', interest: 'creative studio' },
          idempotencyKey: 'ws06-approved-interest-capture',
        },
      },
    );
    assert.equal(capture.response.status, 200);
    assert.deepEqual(
      JSON.parse(
        scalar(
          `SELECT response FROM website_form_submissions WHERE form_version_id='${formVersionId}'`,
        ),
      ),
      { audience: 'older-adults', interest: 'creative studio' },
    );
    assert.equal(scalar('SELECT count(*) FROM website_form_submissions'), '1');

    // The question form: turned on once, then updated in place, so the hosted
    // page still finds one form.
    const formsPath =
      '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/forms' as const;
    const formsParams = { path: { ...path, websiteId } };
    const askQuestions = (consentText: string, idempotencyKey: string) =>
      client.POST(formsPath, {
        params: formsParams,
        headers: harborHeaders,
        body: {
          kind: 'inquiry',
          configuration: { fields: ['name', 'email', 'message'] },
          consentText,
          idempotencyKey,
        },
      });
    const turnedOn = await askQuestions('We reply by email.', 'ws06-ask-1');
    assert.equal(turnedOn.response.status, 200, JSON.stringify(turnedOn.error));
    const reworded = await askQuestions('We reply soon.', 'ws06-ask-2');
    assert.equal(reworded.response.status, 200, JSON.stringify(reworded.error));
    assert.equal(reworded.data?.id, turnedOn.data?.id);
    assert.equal(reworded.data?.revision, 2);
    const repeated = await askQuestions('We reply by email.', 'ws06-ask-1');
    assert.deepEqual(repeated.data, turnedOn.data);
    const listedForms = await client.GET(formsPath, {
      params: formsParams,
      headers: harborHeaders,
    });
    assert.equal(listedForms.response.status, 200);
    // This run sets no website form key, and the read says so.
    assert.equal(listedForms.data?.hostedDelivery, 'not_configured');
    assert.deepEqual(
      listedForms.data.items
        .map((item) => [item.kind, item.revision, item.consentText])
        .sort(),
      [
        ['inquiry', 2, 'We reply soon.'],
        [
          'interest',
          1,
          'I agree to use this interest response for site launch follow-up.',
        ],
      ],
    );
    await signIn('outsider');
    const foreignForms = await client.GET(formsPath, {
      params: formsParams,
      headers: harborHeaders,
    });
    assert.ok([403, 404].includes(foreignForms.response.status));
    const foreignForm = await askQuestions('Not theirs.', 'ws06-ask-foreign');
    assert.ok([403, 404].includes(foreignForm.response.status));
    await signIn('staff-a');

    const openRegistration = await client.POST(
      '/api/v1/classes/{classId}/registration',
      {
        params: { path: { classId: IDS.class } },
        headers: harborHeaders,
        body: {
          open: true,
          audience: 'open',
          idempotencyKey: 'ws06-enable-enrollment',
        },
      },
    );
    assert.equal(openRegistration.response.status, 200);
    const managedClassLink = await client.POST(
      '/api/v1/organizations/{organizationId}/go-links',
      {
        params: { path: { organizationId: IDS.organization } },
        headers: harborHeaders,
        body: {
          code: 'harbor-first-class',
          title: 'Harbor writing studio',
          classId: IDS.class,
          siteId: null,
          startsAt: new Date(Date.now() - 60_000).toISOString(),
          expiresAt: null,
          idempotencyKey: 'ws06-first-class-link',
        },
      },
    );
    assert.equal(managedClassLink.response.status, 200);
    const publicClient = createBecomunaClient(api.baseUrl);
    const publicClass = await publicClient.GET(
      '/api/v1/go/{code}/destination',
      {
        params: { path: { code: 'harbor-first-class' } },
        cache: 'no-store',
      },
    );
    assert.equal(publicClass.response.status, 200);
    assert.equal(publicClass.data?.kind, 'class');
    const linkedClassId = publicClass.data?.classId;
    assert.equal(linkedClassId, IDS.class);
    assert.ok(linkedClassId);
    assert.equal(
      scalar(
        `SELECT count(*) FROM class_enrollments
           WHERE person_id='${IDS.outsider}' AND class_id='${IDS.class}'`,
      ),
      '0',
      'Opening the public link does not enroll a visitor',
    );
    await signIn('outsider');
    const learnerApplication = await client.POST('/api/v1/applications', {
      body: {
        deploymentId: IDS.deployment,
        personId: IDS.outsider,
        idempotencyKey: 'ws06-first-learner-application',
      },
    });
    assert.equal(learnerApplication.response.status, 200);
    const learnerApplicationId = text(learnerApplication.data, 'applicationId');
    await signIn('staff-a');
    const learnerDecision = await client.POST(
      '/api/v1/applications/{applicationId}/decisions',
      {
        params: { path: { applicationId: learnerApplicationId } },
        headers: harborHeaders,
        body: {
          decision: 'admit',
          reason: 'Approved launch learner.',
          idempotencyKey: 'ws06-first-learner-admission',
        },
      },
    );
    assert.equal(learnerDecision.response.status, 200);
    await signIn('outsider');
    const firstEnrollment = await client.POST('/api/v1/class-enrollments', {
      body: {
        personId: IDS.outsider,
        classId: linkedClassId,
        creditMode: 'noncredit',
        admissionOfferId: text(learnerDecision.data, 'offerId'),
        idempotencyKey: 'ws06-first-learner-enrollment',
      },
    });
    assert.equal(firstEnrollment.response.status, 200);
    const enrollmentId = text(firstEnrollment.data, 'classEnrollmentId');
    const participation = await client.GET('/api/v1/me/participation');
    assert.equal(participation.response.status, 200);
    assert.ok(
      participation.data?.items.some(
        (item) =>
          item.id === enrollmentId &&
          item.classId === linkedClassId &&
          item.state === 'active' &&
          item.creditMode === 'noncredit',
      ),
    );
    const learningClasses = await client.GET('/api/v1/learning-classes');
    assert.equal(learningClasses.response.status, 200);
    assert.ok(
      learningClasses.data?.items.some((item) => item.id === linkedClassId),
    );
    const publicRoster = await publicClient.GET(
      '/api/v1/classes/{classId}/roster',
      { params: { path: { classId: linkedClassId } } },
    );
    assert.equal(publicRoster.response.status, 401);
    await signIn('teacher-a');
    const restrictedRoster = await client.GET(
      '/api/v1/classes/{classId}/roster',
      {
        params: { path: { classId: linkedClassId } },
        headers: harborHeaders,
      },
    );
    assert.equal(restrictedRoster.response.status, 200);
    assert.ok(
      !restrictedRoster.data?.items.some((item) => item.id === enrollmentId),
      'Enrollment alone does not grant access to a learner record.',
    );

    // The learner shares their record with the class teacher, recording an
    // instruction consent; enrollment alone never grants it.
    const shares =
      '/api/v1/class-enrollments/{classEnrollmentId}/record-shares' as const;
    // The learner belongs to no organization, so sends no organization header.
    const shareRequest = {
      params: { path: { classEnrollmentId: enrollmentId } },
    };
    const shareBody = {
      granteeId: IDS.teacher,
      validTo: new Date(Date.now() + 86_400_000).toISOString(),
      idempotencyKey: 'ws06-learner-record-share',
    };
    const teacherOnBehalf = await client.POST(shares, {
      ...shareRequest,
      headers: harborHeaders,
      body: shareBody,
    });
    assert.equal(teacherOnBehalf.response.status, 404);
    // Who may share is offered exactly the teachers the command accepts.
    const optionsFor = (learnerId: string) =>
      client.GET('/api/v1/learners/{learnerId}/record-share-options', {
        params: { path: { learnerId } },
      });
    const mySharesPath = '/api/v1/classes/{classId}/record-shares' as const;
    const myShares = () =>
      client.GET(mySharesPath, {
        params: { path: { classId: linkedClassId } },
        headers: harborHeaders,
      });
    assert.equal((await optionsFor(IDS.outsider)).response.status, 404);
    assert.deepEqual((await myShares()).data?.items, []);
    // A guardian whose authority does not cover instruction.
    await signIn('guardian-a');
    assert.equal(
      (await optionsFor('f1000000-0000-4000-8000-000000000029')).response
        .status,
      404,
    );
    await signIn('outsider');
    const offered = await optionsFor(IDS.outsider);
    assert.equal(offered.response.status, 200, JSON.stringify(offered.error));
    const offeredHere = offered.data?.items.filter(
      (item) => item.classId === linkedClassId,
    );
    assert.deepEqual(
      offeredHere?.map((item) => [item.classEnrollmentId, item.granteeId]),
      [[enrollmentId, IDS.teacher]],
    );
    assert.ok(
      Date.parse(offeredHere?.[0]?.latestValidTo ?? '') >
        Date.parse(shareBody.validTo),
    );
    const notTeacher = await client.POST(shares, {
      ...shareRequest,
      body: {
        ...shareBody,
        granteeId: IDS.staff,
        idempotencyKey: 'ws06-learner-record-assistant',
      },
    });
    assert.equal(notTeacher.response.status, 422);
    const tooLong = await client.POST(shares, {
      ...shareRequest,
      body: {
        ...shareBody,
        validTo: new Date(Date.now() + 400 * 86_400_000).toISOString(),
        idempotencyKey: 'ws06-learner-record-too-long',
      },
    });
    assert.equal(tooLong.response.status, 422);
    const shared = await client.POST(shares, {
      ...shareRequest,
      body: shareBody,
    });
    assert.equal(shared.response.status, 200, JSON.stringify(shared.error));
    assert.equal(shared.data?.granteeId, IDS.teacher);
    assert.equal(shared.data?.learnerId, IDS.outsider);
    const sharedReplay = await client.POST(shares, {
      ...shareRequest,
      body: shareBody,
    });
    assert.deepEqual(sharedReplay.data, shared.data);
    const sharedTwice = await client.POST(shares, {
      ...shareRequest,
      body: { ...shareBody, idempotencyKey: 'ws06-learner-record-again' },
    });
    assert.equal(sharedTwice.response.status, 409);
    const shareGrantId = text(shared.data, 'grantId');
    assert.ok(
      !(await optionsFor(IDS.outsider)).data?.items.some(
        (item) => item.classId === linkedClassId,
      ),
      'A teacher it is already shared with is not offered.',
    );
    // The learner is not a teacher of the class, and neither is one elsewhere.
    const learnerReads = await client.GET(mySharesPath, {
      params: { path: { classId: linkedClassId } },
    });
    assert.equal(learnerReads.response.status, 404);
    await signIn('teacher-b');
    const elsewhere = await client.GET(mySharesPath, {
      params: { path: { classId: linkedClassId } },
      headers: { 'X-Becomuna-Organization': IDS.otherOrganization },
    });
    assert.equal(elsewhere.response.status, 404);
    await signIn('teacher-a');
    const heldShares = await myShares();
    assert.equal(heldShares.response.status, 200);
    assert.deepEqual(
      heldShares.data?.items.map((item) => [
        item.grantId,
        item.learnerId,
        item.validTo,
      ]),
      [[shareGrantId, IDS.outsider, shared.data?.validTo]],
    );
    const instructorRoster = await client.GET(
      '/api/v1/classes/{classId}/roster',
      {
        params: { path: { classId: linkedClassId } },
        headers: harborHeaders,
      },
    );
    assert.equal(instructorRoster.response.status, 200);
    assert.ok(
      instructorRoster.data?.items.some(
        (item) =>
          item.id === enrollmentId &&
          item.personId === IDS.outsider &&
          item.state === 'active' &&
          item.creditMode === 'noncredit',
      ),
    );
    // Reading the record does not let the teacher decide who else may.
    const teacherEnds = await client.POST(
      '/api/v1/learner-record-shares/{grantId}/revocation',
      { params: { path: { grantId: shareGrantId } } },
    );
    assert.equal(teacherEnds.response.status, 404);
    // Ending the share ends the teacher's access to the learner record.
    await signIn('outsider');
    const unshared = await client.POST(
      '/api/v1/learner-record-shares/{grantId}/revocation',
      { params: { path: { grantId: shareGrantId } } },
    );
    assert.equal(unshared.response.status, 200);
    const shareList = await client.GET(
      '/api/v1/learners/{learnerId}/record-shares',
      { params: { path: { learnerId: IDS.outsider } } },
    );
    assert.equal(shareList.response.status, 200);
    assert.deepEqual(
      shareList.data?.items.map((item) => [item.grantId, item.state]),
      [[shareGrantId, 'revoked']],
    );
    await signIn('teacher-a');
    const revokedRoster = await client.GET('/api/v1/classes/{classId}/roster', {
      params: { path: { classId: linkedClassId } },
      headers: harborHeaders,
    });
    assert.ok(
      !revokedRoster.data?.items.some((item) => item.id === enrollmentId),
    );
    assert.deepEqual((await myShares()).data?.items, []);
    const othersShares = await client.GET(
      '/api/v1/learners/{learnerId}/record-shares',
      { params: { path: { learnerId: IDS.outsider } }, headers: harborHeaders },
    );
    assert.equal(othersShares.response.status, 404);
    await signIn('staff-a');
    assert.equal(
      scalar(
        `SELECT count(*) FROM class_enrollments
           WHERE person_id='${IDS.outsider}' AND class_id='${IDS.class}' AND state='active'`,
      ),
      '1',
    );

    const goLinksBeforeUnsafe = scalar('SELECT count(*) FROM website_go_links');
    const unsafe = await client.POST(
      '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/go-links',
      {
        params: { path: { ...path, websiteId } },
        headers: harborHeaders,
        body: {
          code: 'unsafe-redirect',
          destination: '//evil.example.test/steal',
          expiresAt: null,
          idempotencyKey: 'ws06-unsafe-go-link',
        },
      },
    );
    assert.equal(unsafe.response.status, 422);
    assert.equal(
      scalar('SELECT count(*) FROM website_go_links'),
      goLinksBeforeUnsafe,
    );

    const safeLinkBody = {
      code: 'harbor-safe',
      destination: '/apply/community',
      expiresAt: null,
      idempotencyKey: 'ws06-safe-go-link',
    } as const;
    const safeLink = await client.POST(
      '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/go-links',
      {
        params: { path: { ...path, websiteId } },
        headers: harborHeaders,
        body: safeLinkBody,
      },
    );
    assert.equal(safeLink.response.status, 200);
    const safeLinkId = text(safeLink.data, 'id');
    const safeLinkReplay = await client.POST(
      '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/go-links',
      {
        params: { path: { ...path, websiteId } },
        headers: harborHeaders,
        body: safeLinkBody,
      },
    );
    assert.equal(safeLinkReplay.response.status, 200);
    assert.equal(text(safeLinkReplay.data, 'id'), safeLinkId);
    const safeResolve = await client.GET('/api/v1/go/{code}', {
      params: { path: { code: safeLinkBody.code } },
    });
    assert.equal(safeResolve.response.status, 200);
    assert.equal(text(safeResolve.data, 'destination'), '/apply/community');

    const revokedLink = await client.DELETE(
      '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/go-links/{linkId}',
      {
        params: { path: { ...path, websiteId, linkId: safeLinkId } },
        headers: harborHeaders,
      },
    );
    assert.equal(revokedLink.response.status, 200);
    assert.equal(text(revokedLink.data, 'state'), 'disabled');
    const revokedResolve = await client.GET('/api/v1/go/{code}', {
      params: { path: { code: safeLinkBody.code } },
    });
    assert.equal(revokedResolve.response.status, 404);

    const expiringLink = await client.POST(
      '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/go-links',
      {
        params: { path: { ...path, websiteId } },
        headers: harborHeaders,
        body: {
          code: 'harbor-expire',
          destination: '/events/harbor',
          expiresAt: new Date(Date.now() + 500).toISOString(),
          idempotencyKey: 'ws06-expiring-go-link',
        },
      },
    );
    assert.equal(expiringLink.response.status, 200);
    await delay(700);
    const expiredResolve = await client.GET('/api/v1/go/{code}', {
      params: { path: { code: 'harbor-expire' } },
    });
    assert.equal(expiredResolve.response.status, 404);

    const withdrawal = await client.DELETE(
      '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/publication',
      {
        params: { path: { ...path, websiteId } },
        headers: harborHeaders,
      },
    );
    assert.equal(withdrawal.response.status, 200);
    assert.equal(text(withdrawal.data, 'id'), publicationId);
    const withdrawnPublic = await client.GET(
      '/api/v1/public/websites/{hostname}',
      {
        params: { path: { hostname: includedAddress } },
      },
    );
    assert.equal(withdrawnPublic.response.status, 404);
    const withdrawnIncluded = await client.GET(
      '/api/v1/public/websites/{hostname}',
      { params: { path: { hostname: includedAddress } } },
    );
    assert.equal(withdrawnIncluded.response.status, 404);
    const withdrawnDefault = await client.GET(
      '/api/v1/public/websites/{hostname}',
      { params: { path: { hostname: 'harbor-ws06--main.platform.example' } } },
    );
    assert.equal(withdrawnDefault.response.status, 404);
    const withdrawnProbe = await probe('harbor-launch.example.test', websiteId);
    assert.notEqual(withdrawnProbe.code, 0);
    assert.match(withdrawnProbe.stderr, /No accessible publication/);
    assert.equal(withdrawnProbe.stdout, '');
    assert.equal(
      scalar(
        `SELECT withdrawn_at IS NOT NULL FROM website_publications
           WHERE id='${publicationId}'`,
      ),
      't',
    );

    const persisted = scalar(
      `SELECT
           (SELECT count(*) FROM launch_workflows WHERE id='${launchId}') || '|' ||
           (SELECT count(*) FROM work_tasks WHERE launch_id='${launchId}' AND state='completed') || '|' ||
           (SELECT count(*) FROM qualification_decisions WHERE application_id='${applicationId}') || '|' ||
           (SELECT decision FROM qualification_decisions WHERE id='${approvedDecisionId}') || '|' ||
           (SELECT state FROM operating_authorizations WHERE id='${authorizationId}') || '|' ||
           (SELECT count(*) FROM website_publications WHERE id='${publicationId}' AND withdrawn_at IS NOT NULL)`,
    );
    assert.equal(persisted, '1|2|2|approved|approved|1');
    assert.equal(
      scalar(
        `SELECT
             (SELECT count(*) FROM brand_assets
               WHERE brand_version_id='${brandVersionId}'
                 AND asset_id='${mediaId}' AND purpose='logo') || '|' ||
             (SELECT count(*) FROM website_revision_assets
               WHERE website_revision_id='${revisionId}'
                 AND asset_id='${mediaId}' AND purpose='hero') || '|' ||
             (SELECT count(*) FROM website_publications
               WHERE id='${publicationId}' AND website_revision_id='${revisionId}')`,
      ),
      '1|1|1',
    );
    assert.equal(
      scalar(
        `SELECT
             (SELECT count(*) FROM document_versions
               WHERE document_id='${uploadedDocumentId}'
                 AND id='${uploadedVersionId}' AND revision=1
                 AND asset_id='${uploadId}' AND digest='${evidenceDigest}') || '|' ||
             (SELECT count(*) FROM requirement_evidence
               WHERE evaluation_id='${evaluationId}'
                 AND document_version_id='${uploadedVersionId}') || '|' ||
             (SELECT count(*) FROM qualification_review_evidence
               WHERE id='${uploadedEvidenceId}'
                 AND document_version_id='${uploadedVersionId}')`,
      ),
      '1|1|1',
    );
    assert.equal(
      scalar(
        `SELECT count(*) FROM requirement_evidence
           WHERE evaluation_id='${evaluationId}'`,
      ),
      '1',
    );
    assert.equal(
      scalar(
        `SELECT count(*) FROM publication_review_decisions
           WHERE website_revision_id='${revisionId}' AND decision='approved'
             AND evidence_id='${uploadedVersionId}'`,
      ),
      '1',
    );
    assert.equal(
      becomunaError(
        (
          await client.GET(
            '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/launches/{launchId}/readiness',
            {
              params: {
                path: {
                  ...path,
                  organizationId: IDS.otherOrganization,
                  operationId: IDS.otherOperation,
                  siteId: IDS.otherSite,
                  launchId,
                },
              },
              headers: harborHeaders,
            },
          )
        ).error,
      )?.code,
      'not_found',
    );
    // The commercial journey is its own function: as one body the test is too
    // long for the type checker's control flow analysis when ESLint runs it.
    const commercialJourney = async () => {
      // Commercial state is created only through the authenticated API: the
      // seller signs up, and each side gives itself the finance role.
      const seller = await foundSite(api, mailbox, {
        email: 'seller@example.test',
        siteName: 'Curriculum Exchange',
      });
      const operator = await platformOperator(api);
      await approveLaunch(api, seller, operator);
      const asSeller = () => credentials.replace(seller.credential);
      const distributor = seller.organizationId;
      const distributorHeaders = { 'X-Becomuna-Organization': distributor };
      const buyerHeaders = { 'X-Becomuna-Organization': IDS.otherOrganization };
      const { credential = '', personId } = await signIn('outsider');
      const buyer = { credential, personId };
      for (const [organizationId, operationId, person] of [
        [distributor, seller.operationId, seller],
        [IDS.organization, IDS.operation, operator],
        [IDS.otherOrganization, IDS.otherOperation, buyer],
      ] as const) {
        credentials.replace(person.credential);
        await recordAdult(api, {
          organizationId,
          operationId,
          personId: person.personId,
          displayName: 'Finance',
        });
        await giveOrganizationRole(api, {
          organizationId,
          roleCode: 'finance',
          administrator: person,
          person,
        });
      }
      await signIn('staff-a');
      const wholesale = await client.POST('/api/v1/offerings/publications', {
        headers: harborHeaders,
        body: {
          operationId: IDS.operation,
          programTitle: 'Institutional curriculum licensing',
          offeringTitle: 'Community practice license',
          description: 'Published curriculum for institutional distribution.',
          revision: 1,
          creditEligible: false,
          courseVersionIds: [localCourseVersionId],
          idempotencyKey: 'ws06-marketplace-offering',
        },
      });
      assert.equal(
        wholesale.response.status,
        200,
        JSON.stringify(wholesale.error),
      );
      const wholesaleVersion = text(wholesale.data, 'offeringVersionId');
      const pricePath = {
        organizationId: IDS.organization,
        offeringVersionId: wholesaleVersion,
      };
      const price = await client.POST(
        '/api/v1/organizations/{organizationId}/offering-versions/{offeringVersionId}/prices',
        {
          params: { path: pricePath },
          headers: harborHeaders,
          body: {
            amount: '0.00',
            currency: 'USD',
            validFrom: null,
            idempotencyKey: 'ws06-marketplace-price',
          },
        },
      );
      assert.equal(price.response.status, 200, JSON.stringify(price.error));
      const priceId = text(price.data, 'priceId');
      const priceRead = await client.GET(
        '/api/v1/organizations/{organizationId}/offering-versions/{offeringVersionId}/prices',
        { params: { path: pricePath }, headers: harborHeaders },
      );
      assert.equal(priceRead.response.status, 200);
      assert.equal(priceRead.data?.items[0]?.priceId, priceId);
      const listing = await client.POST(
        '/api/v1/organizations/{organizationId}/curriculum-listings',
        {
          params: { path: { organizationId: IDS.organization } },
          headers: harborHeaders,
          body: {
            distributorId: distributor,
            courseVersionId: localCourseVersionId,
            offeringVersionId: wholesaleVersion,
            priceId,
            mandateValidTo: null,
            licenseValidTo: null,
            revenueShareAgreementId: null,
            idempotencyKey: 'ws06-marketplace-listing',
          },
        },
      );
      assert.equal(listing.response.status, 200, JSON.stringify(listing.error));
      const agreementId = text(listing.data, 'agreementId');
      assert.equal(listing.data?.state, 'draft');
      const buyerPath = { organizationId: IDS.otherOrganization };
      await signIn('outsider');
      const undisclosed = await client.GET(
        '/api/v1/organizations/{organizationId}/curriculum-marketplace',
        { params: { path: buyerPath }, headers: buyerHeaders },
      );
      assert.equal(undisclosed.response.status, 200);
      assert.equal(
        undisclosed.data?.items.some((item) => item.listingId === agreementId),
        false,
      );
      const unauthorizedPrice = await client.GET(
        '/api/v1/organizations/{organizationId}/offering-versions/{offeringVersionId}/prices',
        { params: { path: pricePath }, headers: buyerHeaders },
      );
      assert.equal(unauthorizedPrice.response.status, 404);
      asSeller();
      const acceptedListing = await client.POST(
        '/api/v1/organizations/{organizationId}/curriculum-listings/{agreementId}/acceptance',
        {
          params: { path: { organizationId: distributor, agreementId } },
          headers: distributorHeaders,
        },
      );
      assert.equal(
        acceptedListing.response.status,
        200,
        JSON.stringify(acceptedListing.error),
      );
      await signIn('outsider');
      const marketplace = await client.GET(
        '/api/v1/organizations/{organizationId}/curriculum-marketplace',
        { params: { path: buyerPath }, headers: buyerHeaders },
      );
      assert.equal(marketplace.response.status, 200);
      assert.ok(
        marketplace.data?.items.some(
          (item) =>
            item.listingId === agreementId &&
            item.courseVersionId === localCourseVersionId &&
            item.priceId === priceId,
        ),
      );
      const purchaseBody = {
        agreementId,
        priceId,
        idempotencyKey: 'ws06-marketplace-purchase',
      };
      const purchase = await client.POST(
        '/api/v1/organizations/{organizationId}/curriculum-purchases',
        {
          params: { path: buyerPath },
          headers: buyerHeaders,
          body: purchaseBody,
        },
      );
      assert.equal(
        purchase.response.status,
        200,
        JSON.stringify(purchase.error),
      );
      const orderId = text(purchase.data, 'orderId');
      const lineId = text(purchase.data, 'lineId');
      const purchaseReplay = await client.POST(
        '/api/v1/organizations/{organizationId}/curriculum-purchases',
        {
          params: { path: buyerPath },
          headers: buyerHeaders,
          body: purchaseBody,
        },
      );
      assert.deepEqual(purchaseReplay.data, purchase.data);
      const fulfillmentBody = {
        lineId,
        idempotencyKey: 'ws06-marketplace-fulfill',
      };
      const buyerFulfillment = await client.POST(
        '/api/v1/organizations/{organizationId}/curriculum-purchases/{orderId}/fulfillment',
        {
          params: { path: { ...buyerPath, orderId } },
          headers: buyerHeaders,
          body: fulfillmentBody,
        },
      );
      assert.equal(buyerFulfillment.response.status, 404);
      asSeller();
      const fulfilled = await client.POST(
        '/api/v1/organizations/{organizationId}/curriculum-purchases/{orderId}/fulfillment',
        {
          params: { path: { organizationId: distributor, orderId } },
          headers: distributorHeaders,
          body: fulfillmentBody,
        },
      );
      assert.equal(
        fulfilled.response.status,
        200,
        JSON.stringify(fulfilled.error),
      );
      const licenseId = text(fulfilled.data, 'licenseId');
      await signIn('outsider');
      const acquired = await client.GET(
        '/api/v1/organizations/{organizationId}/acquired-curriculum',
        { params: { path: buyerPath }, headers: buyerHeaders },
      );
      assert.equal(acquired.response.status, 200);
      assert.ok(
        acquired.data?.items.some(
          (item) =>
            item.licenseId === licenseId &&
            item.courseVersionId === localCourseVersionId &&
            item.licenseEffective,
        ),
      );
      assert.equal(
        scalar(
          `SELECT count(*) FROM purchase_fulfillments pf
           JOIN purchase_order_lines pl ON pl.id=pf.line_id
           JOIN purchase_orders po ON po.id=pl.order_id
           JOIN content_licenses cl ON cl.id=pf.content_license_id
           WHERE po.id='${orderId}' AND po.buyer_organization_id='${IDS.otherOrganization}'
             AND po.seller_organization_id='${distributor}' AND po.state='completed'
             AND pl.id='${lineId}' AND pl.curriculum_course_version_id='${localCourseVersionId}'
             AND cl.id='${licenseId}' AND cl.licensee_id='${IDS.otherOrganization}'
             AND cl.status='active'`,
        ),
        '1',
      );

      // Paid commerce uses a separate authored version and commercial terms.
      // The payment arrives as the provider's signed event, read back from a
      // stand-in for Stripe; everything else is an SDK command.
      await signIn('staff-a');
      // Publish a dedicated, verified learning resource; do not reuse the
      // unrelated facility evidence or inject curriculum/rights records.
      const paidFileBytes = Buffer.from('WS06 licensed reading material');
      const paidFileDigest = createHash('sha256')
        .update(paidFileBytes)
        .digest('hex');
      providerBytes = paidFileBytes;
      providerType = 'application/pdf';
      const paidUpload = await client.POST('/api/v1/files/uploads', {
        headers: harborHeaders,
        body: {
          operationId: IDS.operation,
          contentType: providerType,
          size: paidFileBytes.length,
          sha256: paidFileDigest,
          idempotencyKey: 'ws06-paid-reading-upload',
        },
      });
      assert.equal(
        paidUpload.response.status,
        200,
        JSON.stringify(paidUpload.error),
      );
      const paidAssetId = text(paidUpload.data, 'uploadId');
      const paidUploadParams = {
        path: { operationId: IDS.operation, uploadId: paidAssetId },
      };
      const paidVerified = await client.POST(
        '/api/v1/operations/{operationId}/files/uploads/{uploadId}/complete',
        { params: paidUploadParams, headers: harborHeaders },
      );
      assert.equal(paidVerified.response.status, 200);
      const paidActivated = await client.POST(
        '/api/v1/operations/{operationId}/files/uploads/{uploadId}/activate',
        { params: paidUploadParams, headers: harborHeaders },
      );
      assert.equal(paidActivated.response.status, 200);
      assert.equal(paidActivated.data?.assetId, paidAssetId);
      const paidRights = await client.POST('/api/v1/curriculum/rights', {
        headers: harborHeaders,
        body: {
          operationId: IDS.operation,
          assetId: paidAssetId,
          idempotencyKey: 'ws06-paid-reading-owner-right',
        },
      });
      assert.equal(paidRights.response.status, 200);
      const paidDistributionRights = await client.POST(
        '/api/v1/organizations/{organizationId}/curriculum-distribution-rights',
        {
          params: { path: { organizationId: IDS.organization } },
          headers: harborHeaders,
          body: {
            distributorId: distributor,
            assetId: paidAssetId,
            validTo: null,
            idempotencyKey: 'ws06-paid-reading-distribution-right',
          },
        },
      );
      assert.equal(
        paidDistributionRights.response.status,
        200,
        JSON.stringify(paidDistributionRights.error),
      );
      const paidDraft = await client.POST('/api/v1/curriculum/drafts', {
        headers: harborHeaders,
        body: {
          operationId: IDS.operation,
          title: 'Paid institutional practice curriculum',
          code: 'WS06-PAID-PRACTICE',
          revision: 1,
          units: [
            {
              title: 'Practice',
              lessons: [
                {
                  title: 'Applied practice',
                  activities: [
                    {
                      title: 'Licensed reading',
                      kind: 'reading',
                      assetId: paidAssetId,
                    },
                  ],
                },
              ],
            },
          ],
          idempotencyKey: 'ws06-paid-curriculum',
        },
      });
      assert.equal(
        paidDraft.response.status,
        200,
        JSON.stringify(paidDraft.error),
      );
      const paidVersion = text(paidDraft.data, 'courseVersionId');
      const paidReview = await client.POST('/api/v1/curriculum/reviews', {
        headers: harborHeaders,
        body: {
          operationId: IDS.operation,
          courseVersionId: paidVersion,
          decision: 'approved',
          idempotencyKey: 'ws06-paid-curriculum-review',
        },
      });
      assert.equal(
        paidReview.response.status,
        200,
        JSON.stringify(paidReview.error),
      );
      const paidPublication = await client.POST(
        '/api/v1/curriculum/publications',
        {
          headers: harborHeaders,
          body: {
            operationId: IDS.operation,
            courseVersionId: paidVersion,
            idempotencyKey: 'ws06-paid-curriculum-publish',
          },
        },
      );
      assert.equal(
        paidPublication.response.status,
        200,
        JSON.stringify(paidPublication.error),
      );
      const paidOffering = await client.POST('/api/v1/offerings/publications', {
        headers: harborHeaders,
        body: {
          operationId: IDS.operation,
          programTitle: 'Paid institutional licensing',
          offeringTitle: 'Paid practice license',
          description: 'Separate paid curriculum product.',
          revision: 1,
          creditEligible: false,
          courseVersionIds: [paidVersion],
          idempotencyKey: 'ws06-paid-offering',
        },
      });
      assert.equal(
        paidOffering.response.status,
        200,
        JSON.stringify(paidOffering.error),
      );
      const paidOfferingVersion = text(paidOffering.data, 'offeringVersionId');
      const paidPrice = await client.POST(
        '/api/v1/organizations/{organizationId}/offering-versions/{offeringVersionId}/prices',
        {
          params: {
            path: {
              organizationId: IDS.organization,
              offeringVersionId: paidOfferingVersion,
            },
          },
          headers: harborHeaders,
          body: {
            amount: '100.00',
            currency: 'USD',
            validFrom: null,
            idempotencyKey: 'ws06-paid-price',
          },
        },
      );
      assert.equal(
        paidPrice.response.status,
        200,
        JSON.stringify(paidPrice.error),
      );
      const paidPriceId = text(paidPrice.data, 'priceId');
      const relationshipId = randomUUID();
      const affiliation = await client.POST('/api/v1/affiliations', {
        headers: harborHeaders,
        body: {
          id: relationshipId,
          typeCode: 'affiliated_with',
          sourceOrganizationId: IDS.organization,
          targetKind: 'organization',
          targetId: distributor,
        },
      });
      assert.ok(
        [200, 201].includes(affiliation.response.status),
        JSON.stringify(affiliation.error),
      );
      asSeller();
      const affiliationAccepted = await client.POST(
        '/api/v1/affiliations/{relationshipId}/acceptance',
        {
          params: { path: { relationshipId } },
          headers: distributorHeaders,
        },
      );
      assert.equal(
        affiliationAccepted.response.status,
        200,
        JSON.stringify(affiliationAccepted.error),
      );
      await signIn('staff-a');
      const terms = await client.POST(
        '/api/v1/organizations/{organizationId}/curriculum-revenue-shares',
        {
          params: { path: { organizationId: IDS.organization } },
          headers: harborHeaders,
          body: {
            relationshipId,
            supplierShareBps: 7000,
            validTo: null,
            idempotencyKey: 'ws06-paid-commercial-terms',
          },
        },
      );
      assert.equal(terms.response.status, 200, JSON.stringify(terms.error));
      const shareId = text(terms.data, 'agreementId');
      asSeller();
      const termsAccepted = await client.POST(
        '/api/v1/organizations/{organizationId}/curriculum-revenue-shares/{agreementId}/decision',
        {
          params: {
            path: { organizationId: distributor, agreementId: shareId },
          },
          headers: distributorHeaders,
          body: { decision: 'accepted' },
        },
      );
      assert.equal(
        termsAccepted.response.status,
        200,
        JSON.stringify(termsAccepted.error),
      );
      assert.equal(termsAccepted.data?.decision, 'accepted');
      await signIn('staff-a');
      const paidListing = await client.POST(
        '/api/v1/organizations/{organizationId}/curriculum-listings',
        {
          params: { path: { organizationId: IDS.organization } },
          headers: harborHeaders,
          body: {
            distributorId: distributor,
            courseVersionId: paidVersion,
            offeringVersionId: paidOfferingVersion,
            priceId: paidPriceId,
            mandateValidTo: null,
            licenseValidTo: null,
            revenueShareAgreementId: shareId,
            idempotencyKey: 'ws06-paid-listing',
          },
        },
      );
      assert.equal(
        paidListing.response.status,
        200,
        JSON.stringify(paidListing.error),
      );
      const paidAgreementId = text(paidListing.data, 'agreementId');
      asSeller();
      const paidListingAccepted = await client.POST(
        '/api/v1/organizations/{organizationId}/curriculum-listings/{agreementId}/acceptance',
        {
          params: {
            path: { organizationId: distributor, agreementId: paidAgreementId },
          },
          headers: distributorHeaders,
        },
      );
      assert.equal(
        paidListingAccepted.response.status,
        200,
        JSON.stringify(paidListingAccepted.error),
      );
      // A buyer registrar places a new Class on the existing authorized
      // buyer deployment. The learner is a separate identity, not the buyer
      // finance administrator. Adoption must fail before purchase fulfillment.
      await signIn('teacher-b');
      const paidBuyerClass = await client.POST('/api/v1/classes', {
        headers: buyerHeaders,
        body: {
          deploymentId: 'f1000000-0000-4000-8000-000000000011',
          title: 'Licensed institutional reading',
          deliveryMode: 'self_paced',
          capacity: 10,
          startsAt: null,
          endsAt: null,
          sessionCount: 0,
          idempotencyKey: 'ws06-paid-buyer-class',
        },
      });
      assert.equal(
        paidBuyerClass.response.status,
        200,
        JSON.stringify(paidBuyerClass.error),
      );
      const paidBuyerClassId = text(paidBuyerClass.data, 'classId');
      const paidBuyerClassPath = { classId: paidBuyerClassId };
      const adoptPaidCurriculum = () =>
        client.POST('/api/v1/classes/{classId}/curriculum-adoptions', {
          params: { path: paidBuyerClassPath },
          headers: buyerHeaders,
          body: {
            courseVersionId: paidVersion,
            idempotencyKey: 'ws06-paid-buyer-adoption',
          },
        });
      const beforeLicenseAdoption = await adoptPaidCurriculum();
      assert.equal(beforeLicenseAdoption.response.status, 422);
      await signIn('outsider');
      const paidPurchaseBody = {
        agreementId: paidAgreementId,
        priceId: paidPriceId,
        idempotencyKey: 'ws06-paid-purchase',
      };
      const paidPurchase = await client.POST(
        '/api/v1/organizations/{organizationId}/curriculum-purchases',
        {
          params: { path: buyerPath },
          headers: buyerHeaders,
          body: paidPurchaseBody,
        },
      );
      assert.equal(
        paidPurchase.response.status,
        200,
        JSON.stringify(paidPurchase.error),
      );
      assert.equal(Number(paidPurchase.data?.unitAmount), 100);
      assert.equal(paidPurchase.data?.courseVersionId, paidVersion);
      const paidOrderId = text(paidPurchase.data, 'orderId');
      const paidLineId = text(paidPurchase.data, 'lineId');
      const paidOrderPath = { orderId: paidOrderId };
      // Candidate routes are not in the generated SDK until registration.
      // Use the existing authenticated session over real HTTP for rehearsal.
      const readback = async (
        organizationId: string,
        suffix: string,
        status = 200,
      ) => {
        const response = await fetch(
          `${api.baseUrl}/api/v1/organizations/${organizationId}/curriculum-purchases${suffix}`,
          {
            headers: {
              Authorization: `Bearer ${credentials.accessToken() ?? ''}`,
              'X-Becomuna-Organization': organizationId,
            },
          },
        );
        const body = (await response.json()) as Record<string, unknown>;
        assert.equal(response.status, status, JSON.stringify(body));
        assert.equal(response.headers.get('cache-control'), 'no-store');
        return body;
      };
      const readPaidOrder = (organizationId: string, status = 200) =>
        readback(organizationId, `/${paidOrderId}`, status);
      await signIn('outsider');
      const submittedRead = await readPaidOrder(IDS.otherOrganization);
      assert.equal(submittedRead['orderId'], paidOrderId);
      assert.equal(submittedRead['orderState'], 'submitted');
      assert.equal(submittedRead['lineState'], 'open');
      assert.equal(submittedRead['courseVersionId'], paidVersion);
      assert.equal(submittedRead['priceId'], paidPriceId);
      assert.equal(submittedRead['currency'], 'USD');
      assert.equal(typeof submittedRead['unitAmount'], 'string');
      assert.equal(Number(submittedRead['unitAmount']), 100);
      assert.equal(submittedRead['invoiceId'], null);
      assert.equal(submittedRead['netAllocated'], null);
      assert.equal(submittedRead['licenseId'], null);
      assert.equal(submittedRead['paymentReady'], false);
      const freeRead = await readback(IDS.otherOrganization, `/${orderId}`);
      assert.equal(freeRead['lineState'], 'fulfilled');
      assert.equal(Number(freeRead['unitAmount']), 0);
      assert.equal(freeRead['licenseEffective'], true);
      assert.equal(freeRead['invoiceId'], null);
      asSeller();
      assert.deepEqual(await readPaidOrder(distributor), submittedRead);
      const pageOne = await readback(distributor, '?limit=1');
      assert.ok(Array.isArray(pageOne['items']));
      assert.equal(pageOne['items'].length, 1);
      assert.equal(typeof pageOne['nextCursor'], 'string');
      const pageTwo = await readback(
        distributor,
        `?limit=99&cursor=${encodeURIComponent(String(pageOne['nextCursor']))}`,
      );
      assert.ok(Array.isArray(pageTwo['items']));
      const firstItems: unknown[] = pageOne['items'];
      const secondItems: unknown[] = pageTwo['items'];
      const orders = [...firstItems, ...secondItems].map((item) => {
        assert.ok(item && typeof item === 'object');
        return item as Record<string, unknown>;
      });
      assert.equal(
        orders.filter((item) => item['orderId'] === paidOrderId).length,
        1,
      );
      assert.equal(
        orders.filter((item) => item['orderId'] === orderId).length,
        1,
      );
      assert.equal(pageTwo['nextCursor'], null);
      await readback(distributor, `/${randomUUID()}`, 404);
      await signIn('teacher-a');
      await readPaidOrder(IDS.organization, 404);
      await signIn('outsider');
      const paidReplay = await client.POST(
        '/api/v1/organizations/{organizationId}/curriculum-purchases',
        {
          params: { path: buyerPath },
          headers: buyerHeaders,
          body: paidPurchaseBody,
        },
      );
      assert.deepEqual(paidReplay.data, paidPurchase.data);
      const deniedInvoice = await client.POST(
        '/api/v1/purchases/{orderId}/invoice',
        {
          params: { path: paidOrderPath },
          headers: buyerHeaders,
        },
      );
      assert.ok([403, 404].includes(deniedInvoice.response.status));
      asSeller();
      const paidInvoice = await client.POST(
        '/api/v1/purchases/{orderId}/invoice',
        {
          params: { path: paidOrderPath },
          headers: distributorHeaders,
        },
      );
      assert.equal(
        paidInvoice.response.status,
        200,
        JSON.stringify(paidInvoice.error),
      );
      const paidInvoiceId = text(paidInvoice.data, 'invoiceId');
      const paidInvoiceLineId = text(paidInvoice.data, 'invoiceLineId');
      assert.equal(Number(paidInvoice.data?.total), 100);
      const invoiceRead = await readPaidOrder(distributor);
      assert.equal(invoiceRead['orderState'], 'accepted');
      assert.equal(invoiceRead['invoiceId'], paidInvoiceId);
      assert.equal(invoiceRead['invoiceLineId'], paidInvoiceLineId);
      assert.equal(Number(invoiceRead['grossAllocated']), 0);
      assert.equal(Number(invoiceRead['invoiceOutstanding']), 100);
      assert.equal(invoiceRead['paymentReady'], false);
      const paidInvoiceReplay = await client.POST(
        '/api/v1/purchases/{orderId}/invoice',
        {
          params: { path: paidOrderPath },
          headers: distributorHeaders,
        },
      );
      assert.deepEqual(paidInvoiceReplay.data, paidInvoice.data);
      const paidFulfillment = () =>
        client.POST(
          '/api/v1/organizations/{organizationId}/curriculum-purchases/{orderId}/fulfillment',
          {
            params: { path: { organizationId: distributor, ...paidOrderPath } },
            headers: distributorHeaders,
            body: {
              lineId: paidLineId,
              idempotencyKey: 'ws06-paid-fulfill',
            },
          },
        );
      const unpaid = await paidFulfillment();
      assert.ok(
        [409, 422].includes(unpaid.response.status),
        JSON.stringify(unpaid.error),
      );
      await signIn('outsider');
      const checkout = await client.POST(
        '/api/v1/organizations/{organizationId}/curriculum-purchases/{orderId}/checkout',
        {
          params: { path: { ...buyerPath, ...paidOrderPath } },
          headers: buyerHeaders,
        },
      );
      assert.equal(
        checkout.response.status,
        200,
        JSON.stringify(checkout.error),
      );
      assert.equal(checkout.data?.invoiceId, paidInvoiceId);
      assert.equal(Number(checkout.data?.total), 100);
      const deliver = async (event: ReturnType<typeof signedPaymentEvent>) =>
        (
          await app.inject({
            method: 'POST',
            url: WEBHOOK_PATH,
            headers: event.headers,
            payload: event.payload,
          })
        ).statusCode;
      const paymentReference = 'pi_ws06_curriculum';
      stripe.intents.set(paymentReference, {
        orderId: paidOrderId,
        amount: 10_000,
        status: 'succeeded',
      });
      const paidEventSignal = signedPaymentEvent(
        'evt_ws06_paid',
        paymentReference,
        paidOrderId,
      );
      // Nothing the provider did not sign counts as payment.
      assert.equal(
        await deliver({
          ...paidEventSignal,
          payload: paidEventSignal.payload.replace('evt_ws06', 'evt_forged'),
        }),
        401,
      );
      asSeller();
      assert.equal(
        Number((await readPaidOrder(distributor))['grossAllocated']),
        0,
      );
      assert.equal(await deliver(paidEventSignal), 204);
      assert.equal(await deliver(paidEventSignal), 204);
      const paymentId = scalar(
        `SELECT id FROM payments WHERE external_id='${paymentReference}'`,
      );
      // The payment was applied as it arrived, so none is left to allocate.
      const allocateAgain = await client.POST(
        '/api/v1/purchases/{orderId}/payment-allocations',
        {
          params: { path: paidOrderPath },
          headers: distributorHeaders,
          body: { paymentId, idempotencyKey: 'ws06-paid-allocation' },
        },
      );
      assert.equal(allocateAgain.response.status, 422);
      const settledRead = await readPaidOrder(distributor);
      assert.equal(Number(settledRead['grossAllocated']), 100);
      assert.equal(Number(settledRead['netAllocated']), 100);
      assert.equal(Number(settledRead['invoiceOutstanding']), 0);
      assert.equal(settledRead['paymentReady'], true);
      assert.equal(settledRead['licenseId'], null);
      const paidFulfilled = await paidFulfillment();
      assert.equal(
        paidFulfilled.response.status,
        200,
        JSON.stringify(paidFulfilled.error),
      );
      const paidLicenseId = text(paidFulfilled.data, 'licenseId');
      const fulfilledRead = await readPaidOrder(distributor);
      assert.equal(fulfilledRead['orderState'], 'completed');
      assert.equal(fulfilledRead['lineState'], 'fulfilled');
      assert.equal(fulfilledRead['licenseId'], paidLicenseId);
      assert.equal(fulfilledRead['licenseEffective'], true);
      assert.equal(fulfilledRead['paymentReady'], false);
      assert.equal(paidFulfilled.data?.courseVersionId, paidVersion);
      assert.deepEqual((await paidFulfillment()).data, paidFulfilled.data);
      await signIn('outsider');
      const paidLibrary = await client.GET(
        '/api/v1/organizations/{organizationId}/acquired-curriculum',
        { params: { path: buyerPath }, headers: buyerHeaders },
      );
      assert.equal(paidLibrary.response.status, 200);
      assert.ok(
        paidLibrary.data?.items.some(
          (item) =>
            item.licenseId === paidLicenseId &&
            item.courseVersionId === paidVersion &&
            item.licenseEffective,
        ),
      );
      await signIn('teacher-b');
      const paidAdoption = await adoptPaidCurriculum();
      assert.equal(
        paidAdoption.response.status,
        200,
        JSON.stringify(paidAdoption.error),
      );
      assert.equal(paidAdoption.data?.courseVersionId, paidVersion);
      assert.deepEqual((await adoptPaidCurriculum()).data, paidAdoption.data);
      const paidAdoptionId = text(paidAdoption.data, 'adoptionId');
      const paidRegistration = await client.POST(
        '/api/v1/classes/{classId}/registration',
        {
          params: { path: paidBuyerClassPath },
          headers: buyerHeaders,
          body: {
            open: true,
            audience: 'open',
            idempotencyKey: 'ws06-paid-buyer-registration',
          },
        },
      );
      assert.equal(paidRegistration.response.status, 200);
      const paidLearnerSession = await signIn('learner-b');
      const beforePaidEnrollment = await client.GET(
        '/api/v1/classes/{classId}/curriculum/activities',
        { params: { path: paidBuyerClassPath } },
      );
      assert.equal(beforePaidEnrollment.response.status, 404);
      const paidEnrollment = await client.POST('/api/v1/class-enrollments', {
        body: {
          personId: 'f1000000-0000-4000-8000-000000000023',
          classId: paidBuyerClassId,
          creditMode: 'noncredit',
          idempotencyKey: 'ws06-paid-buyer-enrollment',
        },
      });
      assert.equal(
        paidEnrollment.response.status,
        200,
        JSON.stringify(paidEnrollment.error),
      );
      const paidEnrollmentId = text(paidEnrollment.data, 'classEnrollmentId');
      const readPaidActivities = () =>
        client.GET('/api/v1/classes/{classId}/curriculum/activities', {
          params: { path: paidBuyerClassPath },
        });
      const paidActivities = await readPaidActivities();
      assert.equal(paidActivities.response.status, 200);
      assert.equal(paidActivities.data?.items.length, 1);
      const paidActivity = paidActivities.data?.items[0];
      const paidActivityId = text(paidActivity, 'activityId');
      assert.deepEqual(paidActivity?.assetIds, [paidAssetId]);
      assert.equal(paidActivity?.completedAt, null);
      const downloadPaidReading = () =>
        client.POST(
          '/api/v1/classes/{classId}/curriculum/activities/{activityId}/files/{assetId}/download',
          {
            params: {
              path: {
                ...paidBuyerClassPath,
                activityId: paidActivityId,
                assetId: paidAssetId,
              },
            },
          },
        );
      const paidDownload = await downloadPaidReading();
      assert.equal(
        paidDownload.response.status,
        200,
        JSON.stringify(paidDownload.error),
      );
      assert.equal(paidDownload.data?.assetId, paidAssetId);
      assert.equal(paidDownload.data?.expiresInSeconds, 60);
      const paidSignedUrl = new URL(text(paidDownload.data, 'url'));
      assert.equal(
        paidSignedUrl.pathname,
        '/test-private/isolated-test/assets/' +
          IDS.organization +
          '/' +
          paidAssetId,
      );
      assert.equal(paidSignedUrl.searchParams.get('X-Amz-Expires'), '60');
      assert.match(
        paidSignedUrl.searchParams.get('X-Amz-Signature') ?? '',
        /^[0-9a-f]{64}$/,
      );
      // Exercise the signed GET over an actual HTTP connection to an isolated
      // provider fixture. Independently validate its SigV4 signature, exact
      // object key and expiry, then compare the returned bytes to the digest
      // used for upload activation. No live R2 credentials are used.
      const fixtureHost = `${'a'.repeat(32)}.r2.cloudflarestorage.com`;
      assert.equal(paidSignedUrl.hostname, fixtureHost);
      const fixtureHmac = (key: string | Buffer, value: string) =>
        createHmac('sha256', key).update(value).digest();
      const paidObjectServer = createServer((request, response) => {
        const target = new URL(request.url ?? '/', 'http://127.0.0.1');
        const query = target.search.slice(1);
        const params = target.searchParams;
        const stamp = params.get('X-Amz-Date') ?? '';
        const date = stamp.slice(0, 8);
        const scope = `${date}/auto/s3/aws4_request`;
        const signature = params.get('X-Amz-Signature') ?? '';
        const unsignedQuery = query.replace(
          /&X-Amz-Signature=[0-9a-f]{64}$/,
          '',
        );
        const issuedAt = Date.parse(
          stamp.replace(
            /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/,
            '$1-$2-$3T$4:$5:$6Z',
          ),
        );
        const canonical = [
          'GET',
          target.pathname,
          unsignedQuery,
          `host:${fixtureHost}\n`,
          'host',
          'UNSIGNED-PAYLOAD',
        ].join('\n');
        const key = fixtureHmac(
          fixtureHmac(
            fixtureHmac(fixtureHmac('AWS4test-secret', date), 'auto'),
            's3',
          ),
          'aws4_request',
        );
        const expected = fixtureHmac(
          key,
          [
            'AWS4-HMAC-SHA256',
            stamp,
            scope,
            createHash('sha256').update(canonical).digest('hex'),
          ].join('\n'),
        ).toString('hex');
        if (
          request.method !== 'GET' ||
          target.pathname !== paidSignedUrl.pathname ||
          params.get('X-Amz-Algorithm') !== 'AWS4-HMAC-SHA256' ||
          params.get('X-Amz-Credential') !== `test-key/${scope}` ||
          params.get('X-Amz-SignedHeaders') !== 'host' ||
          params.get('X-Amz-Expires') !== '60' ||
          !Number.isFinite(issuedAt) ||
          issuedAt > Date.now() ||
          Date.now() >= issuedAt + 60_000 ||
          signature !== expected
        ) {
          response.writeHead(403).end();
          return;
        }
        response
          .writeHead(200, {
            'Content-Type': 'application/pdf',
            'Content-Length': paidFileBytes.length,
          })
          .end(paidFileBytes);
      });
      const paidObjectPort = await listen(paidObjectServer);
      try {
        const fixtureOrigin = `http://127.0.0.1:${paidObjectPort}`;
        const signedGet = await fetch(
          fixtureOrigin + paidSignedUrl.pathname + paidSignedUrl.search,
        );
        assert.equal(signedGet.status, 200);
        assert.equal(signedGet.headers.get('content-type'), 'application/pdf');
        const downloadedBytes = Buffer.from(await signedGet.arrayBuffer());
        assert.deepEqual(downloadedBytes, paidFileBytes);
        assert.equal(
          createHash('sha256').update(downloadedBytes).digest('hex'),
          paidFileDigest,
        );
        const tampered = new URL(paidSignedUrl);
        tampered.searchParams.set('X-Amz-Signature', '0'.repeat(64));
        const tamperedGet = await fetch(
          fixtureOrigin + tampered.pathname + tampered.search,
        );
        assert.equal(tamperedGet.status, 403);
        await tamperedGet.arrayBuffer();
      } finally {
        await new Promise<void>((resolve, reject) => {
          paidObjectServer.close((error) =>
            error ? reject(error) : resolve(),
          );
        });
      }
      const paidStudy = await client.POST(
        '/api/v1/class-enrollments/{enrollmentId}/study-sessions',
        {
          params: { path: { enrollmentId: paidEnrollmentId } },
          body: {
            clientId: randomUUID(),
            idempotencyKey: 'ws06-paid-buyer-study',
          },
        },
      );
      assert.equal(paidStudy.response.status, 201);
      const paidStudyId = text(paidStudy.data, 'studyId');
      await delay(20);
      const paidEventAt = new Date().toISOString();
      const paidEventBody = {
        activityId: paidActivityId,
        eventKey: 'ws06-paid-buyer-activity',
        kind: 'completed',
        occurredAt: paidEventAt,
        payload: { source: 'authenticated-client' },
      };
      const recordPaidActivity = (body = paidEventBody) =>
        client.POST('/api/v1/study-sessions/{studyId}/activities', {
          params: { path: { studyId: paidStudyId } },
          body,
        });
      const paidEvent = await recordPaidActivity();
      assert.equal(paidEvent.response.status, 201);
      const completePaidActivity = () =>
        client.POST(
          '/api/v1/study-sessions/{studyId}/activities/{activityId}/completion',
          {
            params: {
              path: { studyId: paidStudyId, activityId: paidActivityId },
            },
            body: { idempotencyKey: 'ws06-paid-buyer-completion' },
          },
        );
      const paidCompletion = await completePaidActivity();
      assert.equal(paidCompletion.response.status, 201);
      const paidCompletionId = text(paidCompletion.data, 'completionId');
      const completedActivities = await readPaidActivities();
      assert.equal(completedActivities.response.status, 200);
      assert.ok(completedActivities.data?.items[0]?.completedAt);
      await signIn('learner-a');
      assert.equal((await readPaidActivities()).response.status, 404);
      assert.equal((await downloadPaidReading()).response.status, 404);
      assert.equal(
        scalar(
          `SELECT count(*) FROM course_adoptions ca
           JOIN class_curriculum_adoptions cca ON cca.adoption_id=ca.id
           JOIN class_enrollments ce ON ce.class_id=cca.class_id
           WHERE ca.id='${paidAdoptionId}' AND ca.license_id='${paidLicenseId}'
             AND ca.course_version_id='${paidVersion}'
             AND ca.operation_id='${IDS.otherOperation}'
             AND ce.id='${paidEnrollmentId}' AND ce.state='active'`,
        ),
        '1',
      );
      asSeller();
      const accrual = await client.POST(
        '/api/v1/organizations/{organizationId}/curriculum-supplier-payables/accrual',
        {
          params: { path: { organizationId: distributor } },
          headers: distributorHeaders,
          body: { orderId: paidOrderId, paymentId },
        },
      );
      assert.equal(accrual.response.status, 200, JSON.stringify(accrual.error));
      assert.equal(Number(accrual.data?.amount), 70);
      assert.equal(accrual.data?.state, 'pending');
      const payableId = text(accrual.data, 'payableId');
      const reviewPayable = (
        action: 'approve' | 'reconcile',
        expectedAmount: string,
        idempotencyKey: string,
      ) =>
        client.POST(
          '/api/v1/organizations/{organizationId}/curriculum-supplier-payables/{payableId}/review',
          {
            params: { path: { organizationId: distributor, payableId } },
            headers: distributorHeaders,
            body: {
              orderId: paidOrderId,
              paymentId,
              action,
              expectedAmount,
              idempotencyKey,
            },
          },
        );
      const approvedPayable = await reviewPayable(
        'approve',
        '70.00',
        'ws06-paid-approve',
      );
      assert.equal(
        approvedPayable.response.status,
        200,
        JSON.stringify(approvedPayable.error),
      );
      assert.equal(approvedPayable.data?.state, 'approved');
      const refund = async (amount: number, key: string) => {
        const requested = await client.POST(
          '/api/v1/organizations/{organizationId}/curriculum-purchases/{orderId}/refunds',
          {
            params: { path: { organizationId: distributor, ...paidOrderPath } },
            headers: distributorHeaders,
            body: { amount: String(amount), idempotencyKey: `${key}-request` },
          },
        );
        assert.equal(
          requested.response.status,
          200,
          JSON.stringify(requested.error),
        );
        const refundId = text(requested.data, 'refundId');
        const reference =
          [...stripe.refunds].find(
            ([, sent]) => sent.refundId === refundId,
          )?.[0] ?? '';
        assert.equal(
          await deliver(
            signedRefundEvent(`evt_ws06_refund_${amount}`, reference, refundId),
          ),
          204,
        );
        const body = { refundId, idempotencyKey: key };
        const result = await client.POST(
          '/api/v1/purchases/{orderId}/refund-allocations',
          {
            params: { path: paidOrderPath },
            headers: distributorHeaders,
            body,
          },
        );
        assert.equal(result.response.status, 200, JSON.stringify(result.error));
        assert.equal(Number(result.data?.amount), amount);
        const replay = await client.POST(
          '/api/v1/purchases/{orderId}/refund-allocations',
          {
            params: { path: paidOrderPath },
            headers: distributorHeaders,
            body,
          },
        );
        assert.deepEqual(replay.data, result.data);
        return result.data;
      };
      const partialRefund = await refund(40, 'ws06-paid-partial-refund');
      assert.equal(Number(partialRefund?.allocated), 60);
      const partialRead = await readPaidOrder(distributor);
      assert.equal(Number(partialRead['grossAllocated']), 100);
      assert.equal(Number(partialRead['refunded']), 40);
      assert.equal(Number(partialRead['netAllocated']), 60);
      assert.equal(Number(partialRead['invoiceOutstanding']), 40);
      assert.equal(partialRead['licenseEffective'], true);
      // Partial refunds must not remove the still-effective license.
      credentials.replace(text(paidLearnerSession, 'credential'));
      assert.equal((await readPaidActivities()).response.status, 200);
      assert.equal((await downloadPaidReading()).response.status, 200);
      asSeller();
      const revised = await reviewPayable(
        'reconcile',
        '42.00',
        'ws06-paid-reconcile',
      );
      assert.equal(revised.response.status, 200, JSON.stringify(revised.error));
      assert.equal(Number(revised.data?.amount), 42);
      assert.equal(revised.data?.state, 'pending');
      const reapproved = await reviewPayable(
        'approve',
        '42.00',
        'ws06-paid-reapprove',
      );
      assert.equal(
        reapproved.response.status,
        200,
        JSON.stringify(reapproved.error),
      );
      assert.equal(reapproved.data?.state, 'approved');
      const finalRefund = await refund(60, 'ws06-paid-final-refund');
      assert.equal(Number(finalRefund?.allocated), 0);
      const cancelled = await reviewPayable(
        'reconcile',
        '0.00',
        'ws06-paid-cancel-payable',
      );
      assert.equal(
        cancelled.response.status,
        200,
        JSON.stringify(cancelled.error),
      );
      assert.equal(cancelled.data?.state, 'cancelled');
      assert.equal(Number(cancelled.data?.amount), 0);
      // Revocation removes licensed content, not the learner's Class
      // membership or historical evidence. Preserve the original session.
      credentials.replace(text(paidLearnerSession, 'credential'));
      const revokedActivities = await readPaidActivities();
      assert.equal(revokedActivities.response.status, 200);
      assert.deepEqual(revokedActivities.data, {
        items: [],
        nextCursor: null,
      });
      assert.equal((await downloadPaidReading()).response.status, 404);
      assert.deepEqual((await recordPaidActivity()).data, paidEvent.data);
      assert.deepEqual(
        (await completePaidActivity()).data,
        paidCompletion.data,
      );
      const deniedNewPaidEvent = await recordPaidActivity({
        ...paidEventBody,
        eventKey: 'ws06-paid-buyer-after-refund',
      });
      assert.ok([403, 404].includes(deniedNewPaidEvent.response.status));
      assert.equal(
        scalar(
          `SELECT
             (SELECT count(*) FROM learner_activity_events
                WHERE study_session_id='${paidStudyId}') || '|' ||
             (SELECT count(*) FROM activity_completions
                WHERE id='${paidCompletionId}'
                  AND class_enrollment_id='${paidEnrollmentId}'
                  AND activity_id='${paidActivityId}'
                  AND completed_at IS NOT NULL)`,
        ),
        '1|1',
      );
      await signIn('outsider');
      const refundedRead = await readPaidOrder(IDS.otherOrganization);
      assert.equal(refundedRead['orderState'], 'completed');
      assert.equal(refundedRead['lineState'], 'refunded');
      assert.equal(Number(refundedRead['grossAllocated']), 100);
      assert.equal(Number(refundedRead['refunded']), 100);
      assert.equal(Number(refundedRead['netAllocated']), 0);
      assert.equal(Number(refundedRead['invoiceOutstanding']), 100);
      assert.equal(refundedRead['licenseId'], paidLicenseId);
      assert.equal(refundedRead['licenseStatus'], 'revoked');
      assert.equal(refundedRead['licenseEffective'], false);
      assert.equal(refundedRead['paymentReady'], false);
      const refundedLibrary = await client.GET(
        '/api/v1/organizations/{organizationId}/acquired-curriculum',
        { params: { path: buyerPath }, headers: buyerHeaders },
      );
      assert.equal(refundedLibrary.response.status, 200);
      assert.ok(
        refundedLibrary.data?.items.some(
          (item) => item.licenseId === paidLicenseId && !item.licenseEffective,
        ),
      );
      assert.equal(
        scalar(
          `SELECT count(*) FROM purchase_orders po
           JOIN purchase_order_lines pl ON pl.order_id=po.id
           JOIN purchase_fulfillments pf ON pf.line_id=pl.id
           JOIN content_licenses cl ON cl.id=pf.content_license_id
           JOIN partner_payables pp ON pp.payment_id='${paymentId}'
           WHERE po.id='${paidOrderId}' AND pl.id='${paidLineId}'
             AND pl.state='refunded' AND pf.state='refunded'
             AND cl.id='${paidLicenseId}' AND cl.status='revoked'
             AND pp.id='${payableId}' AND pp.state='cancelled' AND pp.amount=0`,
        ),
        '1',
      );
      assert.equal(
        scalar(
          `SELECT count(*) FROM payment_line_allocations WHERE payment_id='${paymentId}'`,
        ),
        '3',
      );
    };
    await commercialJourney();

    // Only provision a disposable worker login on local test clusters.
    if (api.database.provisionsLogins) {
      await signIn('staff-a');
      const abandoned = await client.POST('/api/v1/files/uploads', {
        headers: harborHeaders,
        body: {
          operationId: IDS.operation,
          contentType: 'image/png',
          size: mediaBytes.length,
          sha256: mediaDigest,
          idempotencyKey: 'ws06-abandoned-cleanup',
        },
      });
      assert.equal(abandoned.response.status, 200);
      const abandonedId = text(abandoned.data, 'uploadId');
      adminPsql(
        DATABASE,
        `UPDATE file_upload_intents
             SET expires_at=now()-interval '25 hours'
             WHERE id='${abandonedId}' AND state='pending';
           DO $$ BEGIN
             CREATE ROLE becomuna_file_maintenance_runtime LOGIN PASSWORD '${RUNTIME_PASSWORD}'
               NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
           EXCEPTION WHEN duplicate_object THEN
             ALTER ROLE becomuna_file_maintenance_runtime PASSWORD '${RUNTIME_PASSWORD}';
           END $$;
           GRANT becomuna_file_maintenance TO becomuna_file_maintenance_runtime;
           GRANT CONNECT ON DATABASE ${DATABASE} TO becomuna_file_maintenance_runtime;`,
      );
      const workerUrl = new URL(api.database.runtimeUrl);
      workerUrl.username = 'becomuna_file_maintenance_runtime';
      workerUrl.password = RUNTIME_PASSWORD;
      const workerDatabase = createDatabase({
        connectionString: workerUrl.toString(),
        databaseName: DATABASE,
        runtimeRole: 'becomuna_file_maintenance_runtime',
        appRole: 'becomuna_file_maintenance',
        poolMax: 1,
      });
      const providerCalls: string[] = [];
      const cleanupStorage = createR2Storage(
        {
          accountId: 'a'.repeat(32),
          bucket: 'test-private',
          accessKeyId: 'test-key',
          secretAccessKey: 'test-secret',
          namespace: 'isolated-test',
        },
        (input, init) => {
          assert.equal(typeof input, 'string');
          if (typeof input !== 'string') {
            throw new Error('Expected a signed storage URL');
          }
          const url = new URL(input);
          assert.ok(
            url.pathname.endsWith(
              '/assets/' + IDS.organization + '/' + abandonedId,
            ),
          );
          const method = init?.method;
          assert.ok(method === 'DELETE' || method === 'HEAD');
          providerCalls.push(method);
          return Promise.resolve(
            new Response(null, { status: method === 'DELETE' ? 204 : 404 }),
          );
        },
      );
      try {
        const repository = createAbandonedUploadRepository(workerDatabase);
        const cleanup = await reconcileAbandonedUploads(
          repository,
          cleanupStorage,
          10,
        );
        assert.deepEqual(cleanup, {
          claimed: 1,
          confirmed: 1,
          deferred: 0,
        });
        assert.deepEqual(providerCalls, ['DELETE', 'HEAD']);
        assert.equal(
          scalar(
            `SELECT count(*) FROM file_upload_intents
               WHERE id='${abandonedId}' AND state='cancelled'
                 AND cleanup_confirmed_at IS NOT NULL
                 AND cleanup_claim_id IS NULL`,
          ),
          '1',
        );
        assert.equal(
          scalar(
            `SELECT count(*) FROM file_upload_intents
               WHERE id IN ('${mediaId}','${uploadId}')
                 AND state='verified' AND activated_asset_id=id
                 AND cleanup_confirmed_at IS NULL`,
          ),
          '2',
        );
        assert.deepEqual(
          await reconcileAbandonedUploads(repository, cleanupStorage, 10),
          { claimed: 0, confirmed: 0, deferred: 0 },
        );
        assert.deepEqual(providerCalls, ['DELETE', 'HEAD']);
      } finally {
        await workerDatabase.close();
      }
    }
  } finally {
    await api.close();
    await paymentWorker?.database.close();
  }
});
