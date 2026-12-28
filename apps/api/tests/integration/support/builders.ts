/**
 * Reusable business-state builders for API integration suites.
 *
 * Each builder establishes legitimate state through the canonical API and the
 * generated SDK, as the owning module's real callers do. Builders assert each
 * step succeeded so a failure names the step, not a later symptom. See
 * docs/engineering/TEST-ARCHITECTURE-STANDARD.md.
 */
import assert from 'node:assert/strict';
import type { paths } from '../../../../../packages/sdk/src/index.js';
import type { DisposableApi } from './disposable-api.js';

type Api = Pick<DisposableApi, 'client' | 'signIn'>;
type Body<P extends keyof paths, M extends 'post'> = paths[P][M] extends {
  requestBody?: { content: { 'application/json': infer B } };
}
  ? B
  : never;

/** Organization and operation context headers for a request. */
export function contextHeaders(
  organizationId: string,
  operationId?: string,
): Record<string, string> {
  return operationId
    ? {
        'x-becomuna-organization': organizationId,
        'x-becomuna-operation': operationId,
      }
    : { 'x-becomuna-organization': organizationId };
}

function ok(
  step: string,
  result: { response: Response; error?: unknown },
  status: number,
): void {
  assert.equal(
    result.response.status,
    status,
    `${step}: ${JSON.stringify(result.error)}`,
  );
}

export type RoleGrant = Omit<
  Body<'/api/v1/organizations/{organizationId}/role-assignments', 'post'>,
  'personId'
>;

/**
 * Grants roles to a person as `grantor`, then accepts them as `grantee`,
 * exactly as an administrator and an invited member do.
 */
export async function grantAndAcceptRoles(
  api: Api,
  input: {
    organizationId: string;
    operationId?: string;
    grantor: string;
    grantee: string;
    personId: string;
    grants: readonly RoleGrant[];
  },
): Promise<void> {
  const headers = contextHeaders(input.organizationId, input.operationId);
  await api.signIn(input.grantor);
  for (const grant of input.grants) {
    const granted = await api.client.POST(
      '/api/v1/organizations/{organizationId}/role-assignments',
      {
        headers,
        params: { path: { organizationId: input.organizationId } },
        body: { ...grant, personId: input.personId },
      },
    );
    ok(`grant ${grant.roleCode}`, granted, 201);
  }
  await api.signIn(input.grantee);
  for (const grant of input.grants) {
    const accepted = await api.client.POST(
      '/api/v1/role-assignments/{assignmentId}/acceptance',
      { headers, params: { path: { assignmentId: grant.assignmentId } } },
    );
    ok(`accept ${grant.roleCode}`, accepted, 200);
  }
}

export type CurriculumDraft = Omit<
  Body<'/api/v1/curriculum/drafts', 'post'>,
  'operationId' | 'idempotencyKey'
>;

/**
 * Authors, approves and publishes a curriculum version in an operation and,
 * when `classId` is given, adopts it for that class. The signed-in principal
 * must hold catalog authority (and delivery authority to adopt).
 */
export async function publishCurriculum(
  api: Api,
  input: {
    organizationId: string;
    operationId: string;
    key: string;
    draft: CurriculumDraft;
    adoptForClassId?: string;
  },
): Promise<{ courseVersionId: string }> {
  const headers = contextHeaders(input.organizationId, input.operationId);
  const draft = await api.client.POST('/api/v1/curriculum/drafts', {
    headers,
    body: {
      ...input.draft,
      operationId: input.operationId,
      idempotencyKey: `${input.key}-draft`,
    },
  });
  ok('curriculum draft', draft, 200);
  const courseVersionId = draft.data?.courseVersionId;
  assert.ok(courseVersionId, 'curriculum draft returned no version');
  const reviewed = await api.client.POST('/api/v1/curriculum/reviews', {
    headers,
    body: {
      operationId: input.operationId,
      courseVersionId,
      decision: 'approved',
      idempotencyKey: `${input.key}-review`,
    },
  });
  ok('curriculum review', reviewed, 200);
  const published = await api.client.POST('/api/v1/curriculum/publications', {
    headers,
    body: {
      operationId: input.operationId,
      courseVersionId,
      idempotencyKey: `${input.key}-publish`,
    },
  });
  ok('curriculum publication', published, 200);
  if (input.adoptForClassId) {
    const adopted = await api.client.POST(
      '/api/v1/classes/{classId}/curriculum-adoptions',
      {
        headers,
        params: { path: { classId: input.adoptForClassId } },
        body: { courseVersionId, idempotencyKey: `${input.key}-adopt` },
      },
    );
    ok('curriculum adoption', adopted, 200);
  }
  return { courseVersionId };
}

export type SessionSchedule = Body<
  '/api/v1/classes/{classId}/sessions',
  'post'
>;

/**
 * Schedules a class session and, by default, materializes its activity plan
 * from the adopted curriculum. Returns the synced plan items.
 */
export async function scheduleSession(
  api: Api,
  input: {
    organizationId: string;
    operationId: string;
    classId: string;
    session: SessionSchedule;
    syncActivityPlan?: boolean;
  },
): Promise<{ occurrenceId: string; planItems: number }> {
  const headers = contextHeaders(input.organizationId, input.operationId);
  const scheduled = await api.client.POST(
    '/api/v1/classes/{classId}/sessions',
    {
      headers,
      params: { path: { classId: input.classId } },
      body: input.session,
    },
  );
  ok('schedule session', scheduled, 200);
  const occurrenceId = input.session.occurrenceId;
  if (input.syncActivityPlan === false) {
    return { occurrenceId, planItems: 0 };
  }
  const planned = await api.client.POST(
    '/api/v1/class-sessions/{occurrenceId}/activity-plan/sync',
    { headers, params: { path: { occurrenceId } } },
  );
  ok('activity plan sync', planned, 200);
  return { occurrenceId, planItems: planned.data?.items.length ?? 0 };
}
