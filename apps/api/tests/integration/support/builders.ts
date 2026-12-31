/**
 * Reusable business-state builders for API integration suites.
 *
 * Each builder establishes legitimate state through the canonical API and the
 * generated SDK, as the owning module's real callers do. Builders assert each
 * step succeeded so a failure names the step, not a later symptom. See
 * docs/engineering/TEST-ARCHITECTURE-STANDARD.md.
 */
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import type { paths } from '../../../../../packages/sdk/src/index.js';
import { createR2Storage } from '../../../src/modules/files/storage.js';
import type { AppOptions, DisposableApi } from './disposable-api.js';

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

/** What a step answered, once it succeeded. */
export function expectOk<T>(
  step: string,
  result: { response: Response; data?: T; error?: unknown },
): T {
  assert.ok(
    result.response.ok,
    `${step}: ${result.response.status} ${JSON.stringify(result.error)}`,
  );
  return result.data as T;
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

/** Midnight UTC some days from today, the same for a repeated request. */
function day(offset: number): string {
  const date = new Date();
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString();
}

/**
 * Offers a new program at an operation, as whoever holds catalog authority
 * there. It takes up one of the operation's program authorizations.
 */
export async function offerProgram(
  api: Pick<Api, 'client'>,
  input: {
    operationId: string;
    title: string;
    key: string;
    /** Named only where the operation runs several sites. */
    siteIds?: string[];
  },
): Promise<{ offeringVersionId: string; deploymentId: string }> {
  const published = await api.client.POST('/api/v1/offerings/publications', {
    body: {
      operationId: input.operationId,
      programTitle: input.title,
      offeringTitle: input.title,
      description: `${input.title}, for tests.`,
      revision: 1,
      creditEligible: false,
      idempotencyKey: `${input.key}-publish`,
    },
  });
  ok('offering publication', published, 200);
  const offeringVersionId = published.data?.offeringVersionId;
  assert.ok(offeringVersionId, 'publication returned no offering version');
  const deployed = await api.client.POST('/api/v1/deployments', {
    body: {
      operationId: input.operationId,
      offeringVersionId,
      name: input.title,
      startsAt: day(-1),
      endsAt: day(60),
      ...(input.siteIds ? { siteIds: input.siteIds } : {}),
      idempotencyKey: `${input.key}-deploy`,
    },
  });
  ok('deployment', deployed, 200);
  const deploymentId = deployed.data?.deploymentId;
  assert.ok(deploymentId, 'deployment returned no id');
  return { offeringVersionId, deploymentId };
}

/**
 * Creates a class, self-paced unless a delivery mode is named, and opens its
 * registration to anyone.
 */
export async function openClass(
  api: Pick<Api, 'client'>,
  input: {
    deploymentId: string;
    title: string;
    key: string;
    capacity?: number;
    /** Days from today to the first day. Left out, a self-paced class starts
     * today and one with sessions started yesterday. */
    startsInDays?: number;
    /** Sessions placed with the class: one for a class that meets, by default. */
    sessionCount?: number;
    deliveryMode?: Body<'/api/v1/classes', 'post'>['deliveryMode'];
  },
): Promise<{ classId: string }> {
  const meets = (input.deliveryMode ?? 'self_paced') !== 'self_paced';
  const placed = await api.client.POST('/api/v1/classes', {
    body: {
      deploymentId: input.deploymentId,
      title: input.title,
      deliveryMode: input.deliveryMode ?? 'self_paced',
      sessionCount: input.sessionCount ?? (meets ? 1 : 0),
      startsAt: day(input.startsInDays ?? (meets ? -1 : 0)),
      endsAt: day(30),
      ...(input.capacity ? { capacity: input.capacity } : {}),
      idempotencyKey: `${input.key}-class`,
    },
  });
  ok('class placement', placed, 200);
  const classId = placed.data?.classId;
  assert.ok(classId, 'class placement returned no id');
  const opened = await api.client.POST(
    '/api/v1/classes/{classId}/registration',
    {
      params: { path: { classId } },
      body: {
        open: true,
        audience: 'open',
        idempotencyKey: `${input.key}-registration`,
      },
    },
  );
  ok('class registration', opened, 200);
  return { classId };
}

/** Delivers account email to memory, so a test can redeem its code. */
export function accountMailbox(): {
  options: Pick<AppOptions, 'accountEmail'>;
  codes: ReadonlyMap<string, string>;
  /** Every message accepted, in order. */
  sent: readonly { to: string; subject: string; text: string }[];
  /** The code sent for a challenge, once delivery has settled. */
  codeFor: (challengeId: string) => Promise<string>;
} {
  const codes = new Map<string, string>();
  const sent: { to: string; subject: string; text: string }[] = [];
  return {
    codes,
    sent,
    options: {
      accountEmail: {
        from: 'access@example.test',
        key: randomUUID(),
        provider: {
          send(message) {
            const { to, subject, text } = message;
            sent.push({ to, subject, text });
            const code = message.text.match(/\b[0-9]{8}\b/)?.[0];
            if (code) codes.set(message.deliveryId, code);
            return Promise.resolve({ state: 'accepted' });
          },
        },
      },
    },
    async codeFor(challengeId) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      return codes.get(challengeId) ?? '';
    },
  };
}

/** Creates an account from its emailed code. It belongs to no organization. */
export async function createAccount(
  api: Pick<DisposableApi, 'client' | 'credentials'>,
  mailbox: ReturnType<typeof accountMailbox>,
  input: {
    email: string;
    purpose: 'personal' | 'family';
    givenName: string;
    familyName: string;
    /** An adult's unless a test needs a teenager, who also names a parent. */
    birthDate?: string;
    guardianEmail?: string;
  },
) {
  api.credentials.replace('');
  const sent = await api.client.POST('/api/v1/account-signups', {
    body: { birthDate: '1990-05-04', ...input },
  });
  ok('account signup', sent, 202);
  const challengeId = sent.data?.challengeId ?? '';
  const created = await api.client.POST(
    '/api/v1/account-signups/{challengeId}/completion',
    {
      params: { path: { challengeId } },
      body: {
        email: input.email,
        code: await mailbox.codeFor(challengeId),
        accessCode: 'Fixture-Access-2026!',
      },
    },
  );
  ok('account completion', created, 201);
  assert.ok(created.data);
  return created.data;
}

/**
 * Private object storage and a clean malware scanner for uploads. The test
 * says which bytes the provider holds before each upload completes.
 */
export function fileStore(): {
  options: Pick<AppOptions, 'fileStorage' | 'fileScanner'>;
  serve: (bytes: Uint8Array, contentType: string) => void;
} {
  let held: { bytes: Uint8Array; contentType: string } = {
    bytes: new Uint8Array(),
    contentType: 'application/pdf',
  };
  return {
    options: {
      fileStorage: createR2Storage(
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
      ),
      fileScanner: {
        scan: (object) =>
          Promise.resolve({
            provider: 'fixture-scanner',
            reference: 'fixture-receipt',
            sha256: object.sha256,
            verdict: 'clean',
          }),
      },
    },
    serve(bytes, contentType) {
      held = { bytes, contentType };
    },
  };
}

/**
 * Uploads a file and registers it as a new document of the operation, as the
 * files module's callers do: begin, complete, activate, then declare the
 * document version. Returns the document and its first version.
 */
export async function uploadDocument(
  api: Pick<Api, 'client'>,
  files: { serve: (bytes: Uint8Array, contentType: string) => void },
  input: {
    organizationId: string;
    operationId: string;
    title: string;
    bytes: Uint8Array;
    contentType?: string;
    key: string;
  },
): Promise<{ documentId: string; versionId: string }> {
  const contentType = input.contentType ?? 'application/pdf';
  const headers = contextHeaders(input.organizationId);
  files.serve(input.bytes, contentType);
  const begun = await api.client.POST('/api/v1/files/uploads', {
    headers,
    body: {
      operationId: input.operationId,
      contentType,
      size: input.bytes.length,
      sha256: createHash('sha256').update(input.bytes).digest('hex'),
      idempotencyKey: `${input.key}-upload`,
    },
  });
  ok('upload', begun, 200);
  const uploadId = begun.data?.uploadId ?? '';
  const params = { path: { operationId: input.operationId, uploadId } };
  ok(
    'upload completion',
    await api.client.POST(
      '/api/v1/operations/{operationId}/files/uploads/{uploadId}/complete',
      { params, headers },
    ),
    200,
  );
  ok(
    'upload activation',
    await api.client.POST(
      '/api/v1/operations/{operationId}/files/uploads/{uploadId}/activate',
      { params, headers },
    ),
    200,
  );
  const document = await api.client.POST(
    '/api/v1/operations/{operationId}/files/documents/versions',
    {
      params: { path: { operationId: input.operationId } },
      headers,
      body: {
        uploadId,
        title: input.title,
        expectedRevision: 0,
        idempotencyKey: `${input.key}-document`,
      },
    },
  );
  ok('document version', document, 200);
  return {
    documentId: document.data?.documentId ?? '',
    versionId: document.data?.versionId ?? '',
  };
}

/** Someone signs up and creates a site in a new organization of their own. */
export async function foundSite(
  api: Pick<DisposableApi, 'client' | 'credentials'>,
  mailbox: ReturnType<typeof accountMailbox>,
  input: { email: string; siteName: string },
) {
  api.credentials.replace('');
  const sent = await api.client.POST('/api/v1/site-signups', {
    body: {
      ...input,
      givenName: 'Ada',
      familyName: 'Lovelace',
      timezone: 'America/New_York',
      siteKind: 'physical',
    },
  });
  ok('site signup', sent, 202);
  const challengeId = sent.data?.challengeId ?? '';
  const created = await api.client.POST(
    '/api/v1/site-signups/{challengeId}/completion',
    {
      params: { path: { challengeId } },
      body: {
        email: input.email,
        code: await mailbox.codeFor(challengeId),
        accessCode: 'Site-Founder-2026!',
      },
    },
  );
  ok('site signup completion', created, 201);
  assert.ok(created.data);
  const { credential, personId, site } = created.data;
  return {
    credential: credential ?? '',
    personId,
    organizationId: site.organizationId,
    operationId: site.operationId,
    siteId: site.siteId,
  };
}

/** Records where an in-person site is; it takes rooms only after that. */
export async function giveSiteAddress(
  api: Pick<Api, 'client'>,
  site: { organizationId: string; siteId: string },
): Promise<void> {
  const { organizationId, siteId } = site;
  const request = {
    headers: contextHeaders(organizationId),
    params: { path: { organizationId, siteId } },
  };
  const profile = await api.client.GET(
    '/api/v1/organizations/{organizationId}/sites/{siteId}/profile',
    request,
  );
  ok('site profile', profile, 200);
  assert.ok(profile.data);
  const { profileRevision, status } = profile.data;
  const saved = await api.client.POST(
    '/api/v1/organizations/{organizationId}/sites/{siteId}/setup-details',
    {
      ...request,
      body: {
        id: randomUUID(),
        expected: { siteId, organizationId, profileRevision, status },
        delivery: 'in_person',
        address: {
          line1: '12 Harbor Street',
          city: 'Oakland',
          postalCode: '94607',
          country: 'US',
        },
        mailingAddress: null,
        description: null,
        communityServed: null,
        contactEmail: null,
        contactPhone: null,
        websiteUrl: null,
      },
    },
  );
  ok('site address', saved, 200);
}

/** A site asks to launch, and a platform operator approves it. */
export async function approveLaunch(
  api: Pick<DisposableApi, 'client' | 'credentials'>,
  site: Awaited<ReturnType<typeof foundSite>>,
  operator: { credential: string },
): Promise<void> {
  const { organizationId, operationId, siteId } = site;
  api.credentials.replace(site.credential);
  const asked = await api.client.POST(
    '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/launch-approval/requests',
    {
      headers: contextHeaders(organizationId),
      params: { path: { organizationId, operationId, siteId } },
      body: { idempotencyKey: `launch-request-${siteId}` },
    },
  );
  ok('launch request', asked, 200);
  api.credentials.replace(operator.credential);
  const decided = await api.client.POST(
    '/api/v1/platform/launch-approvals/{applicationId}/decision',
    {
      params: { path: { applicationId: asked.data?.applicationId ?? '' } },
      body: {
        decision: 'approved',
        note: null,
        idempotencyKey: `launch-decision-${siteId}`,
      },
    },
  );
  ok('launch decision', decided, 200);
  api.credentials.replace(site.credential);
}

/** The organization the bootstrap gives its first platform operator. */
export const PLATFORM_ORGANIZATION = 'f1000000-0000-4000-8000-000000000001';

/** Signs in the platform operator that every installation starts with. */
export async function platformOperator(
  api: Pick<DisposableApi, 'signIn'>,
): Promise<{ credential: string; personId: string }> {
  const { credential = '', personId } = await api.signIn(
    'staff-a',
    PLATFORM_ORGANIZATION,
  );
  return { credential, personId };
}

/**
 * The signed-in administrator records an adult's birth date, which roles that
 * open private records or money require.
 */
export async function recordAdult(
  api: Pick<Api, 'client'>,
  input: {
    organizationId: string;
    operationId: string;
    personId: string;
    displayName: string;
  },
): Promise<void> {
  const { organizationId, operationId, personId, displayName } = input;
  const recorded = await api.client.PUT(
    '/api/v1/organizations/{organizationId}/operations/{operationId}/profiles/{profileId}',
    {
      headers: contextHeaders(organizationId),
      params: {
        path: { organizationId, operationId, profileId: randomUUID() },
      },
      body: { personId, displayName, birthDate: '1990-05-04' },
    },
  );
  ok('adult profile', recorded, 200);
}

/** An administrator grants a role in the organization, and its holder accepts. */
export async function giveOrganizationRole(
  api: Pick<DisposableApi, 'client' | 'credentials'>,
  input: {
    organizationId: string;
    roleCode: RoleGrant['roleCode'];
    /** Limits the role to one site. */
    siteId?: string;
    administrator: { credential: string };
    person: { credential: string; personId: string };
  },
): Promise<void> {
  const headers = contextHeaders(input.organizationId);
  const assignmentId = randomUUID();
  api.credentials.replace(input.administrator.credential);
  const granted = await api.client.POST(
    '/api/v1/organizations/{organizationId}/role-assignments',
    {
      headers,
      params: { path: { organizationId: input.organizationId } },
      body: {
        assignmentId,
        personId: input.person.personId,
        roleCode: input.roleCode,
        scopeKind: input.siteId ? 'site' : 'organization',
        scopeId: input.siteId ?? input.organizationId,
      },
    },
  );
  ok(`grant ${input.roleCode}`, granted, 201);
  api.credentials.replace(input.person.credential);
  const accepted = await api.client.POST(
    '/api/v1/role-assignments/{assignmentId}/acceptance',
    { headers, params: { path: { assignmentId } } },
  );
  ok(`accept ${input.roleCode}`, accepted, 200);
}

/**
 * Puts someone on the staff of a class the way an administrator does: a role
 * at the operation, which they accept, a place on its staff, and the class
 * itself.
 */
export async function appointStaff(
  api: Pick<DisposableApi, 'client' | 'credentials'>,
  input: {
    organizationId: string;
    operationId: string;
    classId: string;
    administrator: { credential: string };
    person: { credential: string; personId: string };
    roleCode: 'teacher' | 'room_facilitator';
    staffRole: Body<
      '/api/v1/classes/{classId}/staff-assignments',
      'post'
    >['role'];
    /** When they start, for someone who comes back. Today by default. */
    from?: string;
  },
): Promise<{ roleAssignmentId: string; placementId: string }> {
  const { organizationId, operationId, classId, person, from } = input;
  const headers = contextHeaders(organizationId);
  const roleAssignmentId = randomUUID();
  const placementId = randomUUID();
  api.credentials.replace(input.administrator.credential);
  const granted = await api.client.POST(
    '/api/v1/organizations/{organizationId}/role-assignments',
    {
      headers,
      params: { path: { organizationId } },
      body: {
        assignmentId: roleAssignmentId,
        personId: person.personId,
        roleCode: input.roleCode,
        scopeKind: 'operation',
        scopeId: operationId,
      },
    },
  );
  ok(`grant ${input.roleCode}`, granted, 201);
  api.credentials.replace(person.credential);
  const accepted = await api.client.POST(
    '/api/v1/role-assignments/{assignmentId}/acceptance',
    { headers, params: { path: { assignmentId: roleAssignmentId } } },
  );
  ok(`accept ${input.roleCode}`, accepted, 200);
  api.credentials.replace(input.administrator.credential);
  const placed = await api.client.POST(
    '/api/v1/organizations/{organizationId}/operations/{operationId}/staff-assignments',
    {
      headers,
      params: { path: { organizationId, operationId } },
      body: {
        assignmentId: placementId,
        personId: person.personId,
        role: input.staffRole,
        validFrom: from ?? day(-1),
      },
    },
  );
  ok('staff placement', placed, 200);
  const assigned = await api.client.POST(
    '/api/v1/classes/{classId}/staff-assignments',
    {
      headers,
      params: { path: { classId } },
      body: {
        personId: person.personId,
        assignmentId: randomUUID(),
        role: input.staffRole,
        validFrom: from ?? day(0),
      },
    },
  );
  ok('class staff', assigned, 200);
  return { roleAssignmentId, placementId };
}

/**
 * Records that someone's background check was verified and approves them to
 * supervise rooms. Only sessions that start after this can be theirs, and
 * nobody approves themself.
 */
export async function approveRoomSupervisor(
  api: Pick<Api, 'client'>,
  input: {
    organizationId: string;
    operationId: string;
    personId: string;
    placementId: string;
  },
): Promise<void> {
  const { organizationId, operationId, personId, placementId } = input;
  const headers = contextHeaders(organizationId, operationId);
  const qualificationId = randomUUID();
  const recorded = await api.client.PUT(
    '/api/v1/organizations/{organizationId}/people/{personId}/qualifications/{qualificationId}',
    {
      headers: { ...headers, 'Idempotency-Key': qualificationId },
      params: { path: { organizationId, personId, qualificationId } },
      body: {
        kind: 'clearance',
        title: 'Background check',
        issuer: 'State registry',
        validFrom: day(-1),
        validTo: day(90),
        verified: true,
      },
    },
  );
  ok('clearance', recorded, 200);
  const approved = await api.client.PUT(
    '/api/v1/organizations/{organizationId}/operations/{operationId}/staff-assignments/{assignmentId}/room-supervision',
    {
      headers,
      params: {
        path: { organizationId, operationId, assignmentId: placementId },
      },
      body: {
        qualificationId,
        validTo: day(60),
        idempotencyKey: randomUUID(),
      },
    },
  );
  ok('room supervision', approved, 200);
}

/** Puts a teacher in charge of a class. Returns the role assignment. */
export async function appointTeacher(
  api: Pick<DisposableApi, 'client' | 'credentials'>,
  input: Omit<
    Parameters<typeof appointStaff>[1],
    'person' | 'roleCode' | 'staffRole'
  > & { teacher: { credential: string; personId: string } },
): Promise<string> {
  const { teacher, ...appointment } = input;
  const { roleAssignmentId } = await appointStaff(api, {
    ...appointment,
    person: teacher,
    roleCode: 'teacher',
    staffRole: 'teacher',
  });
  return roleAssignmentId;
}

/**
 * Lets a class's teacher grade one learner: the administrator files the policy
 * that allows it, then grants the teacher access to that learner's gradebook.
 */
export async function allowGrading(
  api: Pick<DisposableApi, 'client' | 'credentials'>,
  files: Parameters<typeof uploadDocument>[1],
  input: {
    organizationId: string;
    operationId: string;
    classEnrollmentId: string;
    administrator: { credential: string };
    teacherId: string;
    roleAssignmentId: string;
    key: string;
    /** Recording grades and reading them are granted apart. */
    permission?: 'read_gradebook' | 'write_gradebook';
  },
): Promise<string> {
  const { organizationId, operationId } = input;
  api.credentials.replace(input.administrator.credential);
  const { versionId } = await uploadDocument(api, files, {
    organizationId,
    operationId,
    title: 'Grading policy',
    bytes: Buffer.from(
      '%PDF-1.4\nTeachers grade the learners in their class.\n',
    ),
    key: `${input.key}-policy`,
  });
  const granted = await api.client.POST(
    '/api/v1/organizations/{organizationId}/operations/{operationId}/learner-gradebook-grants',
    {
      headers: contextHeaders(organizationId),
      params: { path: { organizationId, operationId } },
      body: {
        classEnrollmentId: input.classEnrollmentId,
        granteeId: input.teacherId,
        roleAssignmentId: input.roleAssignmentId,
        permission: input.permission ?? 'write_gradebook',
        evidenceVersionId: versionId,
        validTo: day(20),
        attestation:
          'This teacher grades this learner under the attached grading policy.',
        idempotencyKey: `${input.key}-grading`,
      },
    },
  );
  ok('grading access', granted, 200);
  return granted.data?.grantId ?? '';
}

/**
 * A supplier and its distributor become partners and agree what part of each
 * sale the supplier keeps. Returns the revenue share a paid listing names.
 */
export async function agreeRevenueShare(
  api: Pick<DisposableApi, 'client' | 'credentials'>,
  input: {
    supplier: { credential: string; organizationId: string };
    distributor: { credential: string; organizationId: string };
    supplierShareBps: number;
    key: string;
  },
): Promise<string> {
  const { supplier, distributor, supplierShareBps, key } = input;
  const relationshipId = randomUUID();
  api.credentials.replace(supplier.credential);
  const asked = await api.client.POST('/api/v1/affiliations', {
    headers: contextHeaders(supplier.organizationId),
    body: {
      id: relationshipId,
      typeCode: 'affiliated_with',
      sourceOrganizationId: supplier.organizationId,
      targetKind: 'organization',
      targetId: distributor.organizationId,
    },
  });
  ok('partner request', asked, 201);
  api.credentials.replace(distributor.credential);
  const joined = await api.client.POST(
    '/api/v1/affiliations/{relationshipId}/acceptance',
    {
      headers: contextHeaders(distributor.organizationId),
      params: { path: { relationshipId } },
    },
  );
  ok('partner acceptance', joined, 200);
  api.credentials.replace(supplier.credential);
  const proposed = await api.client.POST(
    '/api/v1/organizations/{organizationId}/curriculum-revenue-shares',
    {
      headers: contextHeaders(supplier.organizationId),
      params: { path: { organizationId: supplier.organizationId } },
      body: {
        relationshipId,
        supplierShareBps,
        validTo: null,
        idempotencyKey: `${key}-share`,
      },
    },
  );
  ok('revenue share', proposed, 200);
  const agreementId = proposed.data?.agreementId ?? '';
  api.credentials.replace(distributor.credential);
  const accepted = await api.client.POST(
    '/api/v1/organizations/{organizationId}/curriculum-revenue-shares/{agreementId}/decision',
    {
      headers: contextHeaders(distributor.organizationId),
      params: {
        path: { organizationId: distributor.organizationId, agreementId },
      },
      body: { decision: 'accepted' },
    },
  );
  ok('revenue share acceptance', accepted, 200);
  return agreementId;
}

/**
 * A supplier publishes a course and offers it, free unless it is sold under a
 * revenue share, through a distributor, which still has to accept the listing.
 */
export async function proposeListing(
  api: Pick<DisposableApi, 'client' | 'credentials' | 'signIn'>,
  input: {
    supplier: Awaited<ReturnType<typeof foundSite>>;
    distributor: Awaited<ReturnType<typeof foundSite>>;
    title: string;
    key: string;
    /** A course the supplier already published. A new one by default. */
    courseVersionId?: string;
    paid?: { amount: string; revenueShareAgreementId: string };
  },
): Promise<{ agreementId: string; priceId: string }> {
  const { supplier, distributor, title, key } = input;
  const headers = contextHeaders(supplier.organizationId);
  api.credentials.replace(supplier.credential);
  const courseVersionId =
    input.courseVersionId ??
    (
      await publishCurriculum(api, {
        organizationId: supplier.organizationId,
        operationId: supplier.operationId,
        key,
        draft: {
          title,
          code: key.toUpperCase(),
          revision: 1,
          units: [
            {
              title: 'Unit 1',
              lessons: [
                {
                  title: 'Lesson 1',
                  activities: [{ title: 'Read', kind: 'reading' }],
                },
              ],
            },
          ],
        },
      })
    ).courseVersionId;
  const offered = await api.client.POST('/api/v1/offerings/publications', {
    headers,
    body: {
      operationId: supplier.operationId,
      programTitle: `${title} for schools`,
      offeringTitle: `${title} license`,
      description: 'Curriculum license.',
      revision: 1,
      creditEligible: false,
      courseVersionIds: [courseVersionId],
      idempotencyKey: `${key}-offering`,
    },
  });
  ok('license offering', offered, 200);
  const offeringVersionId = offered.data?.offeringVersionId ?? '';
  const priced = await api.client.POST(
    '/api/v1/organizations/{organizationId}/offering-versions/{offeringVersionId}/prices',
    {
      headers,
      params: {
        path: { organizationId: supplier.organizationId, offeringVersionId },
      },
      body: {
        amount: input.paid?.amount ?? '0.00',
        currency: 'USD',
        validFrom: null,
        idempotencyKey: `${key}-price`,
      },
    },
  );
  ok('license price', priced, 200);
  const priceId = priced.data?.priceId ?? '';
  const proposed = await api.client.POST(
    '/api/v1/organizations/{organizationId}/curriculum-listings',
    {
      headers,
      params: { path: { organizationId: supplier.organizationId } },
      body: {
        distributorId: distributor.organizationId,
        courseVersionId,
        offeringVersionId,
        priceId,
        mandateValidTo: null,
        licenseValidTo: null,
        revenueShareAgreementId: input.paid?.revenueShareAgreementId ?? null,
        idempotencyKey: `${key}-listing`,
      },
    },
  );
  ok('listing proposal', proposed, 200);
  return { agreementId: proposed.data?.agreementId ?? '', priceId };
}

/** The distributor accepts a listing, which puts it in the marketplace. */
export async function acceptListing(
  api: Pick<DisposableApi, 'client'>,
  organizationId: string,
  agreementId: string,
): Promise<void> {
  const accepted = await api.client.POST(
    '/api/v1/organizations/{organizationId}/curriculum-listings/{agreementId}/acceptance',
    {
      headers: contextHeaders(organizationId),
      params: { path: { organizationId, agreementId } },
    },
  );
  ok('listing acceptance', accepted, 200);
}

/**
 * An administrator takes back every current role a person holds in the
 * organization, except those named. Roles that manage it go last, so someone
 * can also give up their own.
 */
export async function revokeRoles(
  api: Pick<DisposableApi, 'client'>,
  input: {
    organizationId: string;
    personId: string;
    keep?: readonly string[];
  },
): Promise<void> {
  const { organizationId, personId, keep = [] } = input;
  const headers = contextHeaders(organizationId);
  const held = await api.client.GET(
    '/api/v1/organizations/{organizationId}/role-assignments',
    { headers, params: { path: { organizationId }, query: { limit: 99 } } },
  );
  ok('role assignments', held, 200);
  assert.equal(held.data?.nextCursor, null, 'every role is on one page');
  const current = held.data.items.filter(
    (role) =>
      role.personId === personId &&
      role.revokedAt === null &&
      !keep.includes(role.roleCode),
  );
  assert.ok(current.length > 0, 'the person holds a role to take back');
  const manages = (role: (typeof current)[number]) =>
    Number(role.roleCode === 'organization_administrator');
  for (const { assignmentId, roleCode } of current.sort(
    (a, b) => manages(a) - manages(b),
  )) {
    const revoked = await api.client.POST(
      '/api/v1/role-assignments/{assignmentId}/revocation',
      { headers, params: { path: { assignmentId } } },
    );
    ok(`revoke ${roleCode}`, revoked, 200);
  }
}

/** The signed-in learner joins a class that is open to anyone. */
export async function joinClass(
  api: Pick<DisposableApi, 'client'>,
  input: { classId: string; personId: string; key: string },
): Promise<{ classEnrollmentId: string }> {
  const joined = await api.client.POST('/api/v1/class-enrollments', {
    body: {
      classId: input.classId,
      personId: input.personId,
      creditMode: 'noncredit',
      idempotencyKey: `${input.key}-join`,
    },
  });
  ok('class enrollment', joined, 200);
  const classEnrollmentId = joined.data?.classEnrollmentId;
  assert.ok(classEnrollmentId, 'enrollment returned no id');
  return { classEnrollmentId };
}

/**
 * A 15-year-old signs up naming a parent, who approves the account. The
 * parent signs up with the address that the teenager named.
 */
export async function createTeenager(
  api: Pick<DisposableApi, 'client' | 'credentials'>,
  mailbox: ReturnType<typeof accountMailbox>,
  input: {
    familyName: string;
    teenager: { email: string; givenName: string };
    parent: { email: string; givenName: string };
  },
) {
  const { familyName } = input;
  const born = new Date();
  born.setUTCFullYear(born.getUTCFullYear() - 15, 0, 1);
  const teenager = await createAccount(api, mailbox, {
    ...input.teenager,
    familyName,
    purpose: 'personal',
    birthDate: born.toISOString().slice(0, 10),
    guardianEmail: input.parent.email,
  });
  const parent = await createAccount(api, mailbox, {
    ...input.parent,
    familyName,
    purpose: 'family',
  });
  api.credentials.replace(parent.credential ?? '');
  const waiting = await api.client.GET('/api/v1/me/guardian-requests');
  ok('guardian requests', waiting, 200);
  const approved = await api.client.PUT(
    '/api/v1/me/guardian-requests/{requestId}/decision',
    {
      params: { path: { requestId: waiting.data?.items[0]?.requestId ?? '' } },
      body: { decision: 'approved', relationship: 'parent' },
    },
  );
  ok('guardian approval', approved, 200);
  const session = (person: typeof parent) => ({
    credential: person.credential ?? '',
    personId: person.personId,
  });
  return { teenager: session(teenager), parent: session(parent) };
}

/** A teenager asks to join a program, and their parent approves it. */
export async function approveProgram(
  api: Pick<DisposableApi, 'client' | 'credentials'>,
  family: Awaited<ReturnType<typeof createTeenager>>,
  deploymentId: string,
): Promise<void> {
  api.credentials.replace(family.teenager.credential);
  const asked = await api.client.PUT(
    '/api/v1/me/program-approvals/programs/{deploymentId}',
    { params: { path: { deploymentId } } },
  );
  ok('program request', asked, 200);
  api.credentials.replace(family.parent.credential);
  const waiting = await api.client.GET('/api/v1/me/program-approvals');
  ok('program approvals', waiting, 200);
  const approvalId = waiting.data?.items.find(
    (item) => item.deploymentId === deploymentId,
  )?.approvalId;
  assert.ok(approvalId, 'the parent has the request');
  const decided = await api.client.PUT(
    '/api/v1/me/program-approvals/{approvalId}/decision',
    {
      params: { path: { approvalId } },
      body: { decision: 'approved' },
    },
  );
  ok('program approval', decided, 200);
}

/**
 * A teenager joins a class with their parent's approval, and the school
 * confirms what the parent may do for them there.
 */
export async function enrollTeenager(
  api: Pick<DisposableApi, 'client' | 'credentials'>,
  input: {
    family: Awaited<ReturnType<typeof createTeenager>>;
    administrator: { credential: string };
    organizationId: string;
    deploymentId: string;
    classId: string;
    key: string;
    scope: Body<
      '/api/v1/organizations/{organizationId}/guardian-declarations/{declarationId}/confirmation',
      'post'
    >['scope'];
  },
): Promise<{ classEnrollmentId: string }> {
  const { family, organizationId, classId, key } = input;
  await approveProgram(api, family, input.deploymentId);
  api.credentials.replace(family.teenager.credential);
  const enrolled = await joinClass(api, {
    classId,
    personId: family.teenager.personId,
    key,
  });
  api.credentials.replace(input.administrator.credential);
  const waiting = await api.client.GET(
    '/api/v1/organizations/{organizationId}/guardian-declarations',
    { params: { path: { organizationId } } },
  );
  ok('guardian declarations', waiting, 200);
  const confirmed = await api.client.POST(
    '/api/v1/organizations/{organizationId}/guardian-declarations/{declarationId}/confirmation',
    {
      params: {
        path: {
          organizationId,
          declarationId: waiting.data?.items[0]?.declarationId ?? '',
        },
      },
      body: { authorityId: randomUUID(), scope: input.scope },
    },
  );
  ok('guardian confirmation', confirmed, 200);
  return enrolled;
}

/**
 * Publishes a free, noncredit program for adults that takes applications, with
 * every answer a program asks for, and puts its page live with registration
 * open. `setRegistration` opens and closes applications afterwards.
 */
export async function publishAdultProgram(
  api: Pick<DisposableApi, 'client'>,
  input: {
    organizationId: string;
    siteId: string;
    title: string;
    key: string;
    /** How Program Studio lets people in; by application unless named. */
    admission?: 'direct' | 'application' | 'approval' | 'invitation';
  },
) {
  const { organizationId, key } = input;
  const headers = contextHeaders(organizationId);
  const created = await api.client.POST(
    '/api/v1/organizations/{organizationId}/configured-programs',
    {
      headers,
      params: { path: { organizationId } },
      body: {
        blueprintVersionId: null,
        title: input.title,
        description: `${input.title}, for adults.`,
        audience: {
          audience: 'adults',
          minorBasis: null,
          minorBands: [],
          adultBands: [
            'adult_early',
            'adult_core',
            'adult_older',
            'adult_senior',
          ],
          customMinAge: null,
          customMaxAge: null,
          ageMeasuredOn: 'program_start',
          ageCutoffDate: null,
          familyParticipation: 'none',
          ageExceptionsAllowed: false,
        },
        idempotencyKey: `${key}-program`,
      },
    },
  );
  ok('configured program', created, 200);
  const programId = created.data?.programId ?? '';
  const programVersionId = created.data?.programVersionId ?? '';
  const version = {
    headers,
    params: { path: { organizationId, programVersionId } },
  };
  const answers = {
    outcomes: { isCredit: false, isCertificate: false, credentials: [] },
    rules: {
      attendanceStyle: 'per_session',
      minimumAttendancePercent: null,
      minimumSeatHours: null,
      assessmentRequired: false,
      learnersPerAdult: null,
      curriculumApprovalRequired: false,
      eligibility: [],
    },
    calendar: {
      startsOn: day(-1).slice(0, 10),
      endsOn: day(60).slice(0, 10),
      ongoing: false,
      reviewOn: null,
      calendarSource: 'own',
      academicYearId: null,
      dates: [],
      pattern: 'self_paced',
      daysOfWeek: [],
      startTime: null,
      endTime: null,
      timezone: 'America/New_York',
      deliveryMode: 'self_paced',
      onsiteDaysPerWeek: null,
      onsiteSupervised: false,
      siteId: input.siteId,
    },
    admission: {
      admission: input.admission ?? 'application',
      commitment: 'full_program',
      capacity: null,
      waitlist: false,
      familyEnrollment: false,
      registrationWindows: [],
    },
    pricing: {
      priceModel: 'free',
      amount: null,
      currency: null,
      billingInterval: null,
      refundPolicy: null,
      refundTerms: null,
      fundingSources: [],
    },
    page: {
      headline: input.title,
      summary: `${input.title} is free and open to adults.`,
      highlights: [],
      sections: [],
      questions: [],
    },
    review: { jurisdictionId: null },
  };
  let revision = 1;
  for (const [step, answer] of Object.entries(answers)) {
    const saved = await api.client.PUT(
      `/api/v1/organizations/{organizationId}/program-versions/{programVersionId}/${step}` as '/api/v1/organizations/{organizationId}/program-versions/{programVersionId}/review',
      {
        ...version,
        body: {
          expectedRevision: revision,
          ...answer,
          idempotencyKey: `${key}-program-${step}`,
        } as never,
      },
    );
    ok(`program ${step}`, saved, 200);
    revision += 1;
  }
  const published = await api.client.POST(
    '/api/v1/organizations/{organizationId}/program-versions/{programVersionId}/publication',
    {
      ...version,
      body: {
        expectedRevision: revision,
        idempotencyKey: `${key}-program-publish`,
      },
    },
  );
  ok('program publication', published, 200);
  let released = published.data?.revision ?? 1;
  const setRegistration = async (open: boolean) => {
    const changed = await api.client.PUT(
      '/api/v1/organizations/{organizationId}/program-versions/{programVersionId}/registration',
      {
        ...version,
        body: {
          expectedRevision: released,
          open,
          idempotencyKey: `${key}-program-open-${released}`,
        },
      },
    );
    ok('program registration', changed, 200);
    released = changed.data?.revision ?? released + 1;
  };
  await setRegistration(true);
  const live = await api.client.PUT(
    '/api/v1/organizations/{organizationId}/program-versions/{programVersionId}/page-state',
    {
      ...version,
      body: {
        expectedRevision: released,
        live: true,
        idempotencyKey: `${key}-program-live`,
      },
    },
  );
  ok('program page', live, 200);
  released = live.data?.revision ?? released + 1;
  return {
    programId,
    offeringVersionId: published.data?.offeringVersionId ?? '',
    setRegistration,
  };
}

/**
 * The school replaces what a guardian may do for a learner: it ends the
 * authority they hold and verifies a new one.
 */
export async function replaceGuardianAuthority(
  api: Pick<DisposableApi, 'client' | 'credentials'>,
  input: {
    family: Awaited<ReturnType<typeof createTeenager>>;
    administrator: { credential: string };
    organizationId: string;
    scope: Body<
      '/api/v1/organizations/{organizationId}/guardian-authorities',
      'post'
    >['scope'];
  },
): Promise<void> {
  const { family, organizationId, scope } = input;
  api.credentials.replace(family.parent.credential);
  const held = await api.client.GET('/api/v1/guardian-authorities');
  ok('guardian authorities', held, 200);
  const authorities = held.data?.items.filter(
    (item) => item.personId === family.teenager.personId,
  );
  assert.equal(authorities?.length, 1, 'the guardian holds one authority');
  api.credentials.replace(input.administrator.credential);
  const headers = contextHeaders(organizationId);
  const ended = await api.client.POST(
    '/api/v1/guardian-authorities/{authorityId}/revocation',
    {
      headers,
      params: { path: { authorityId: authorities[0]?.authorityId ?? '' } },
    },
  );
  ok('guardian revocation', ended, 200);
  const established = await api.client.POST(
    '/api/v1/organizations/{organizationId}/guardian-authorities',
    {
      headers,
      params: { path: { organizationId } },
      body: {
        authorityId: randomUUID(),
        guardianId: family.parent.personId,
        dependentId: family.teenager.personId,
        scope,
      },
    },
  );
  ok('guardian authority', established, 201);
}
