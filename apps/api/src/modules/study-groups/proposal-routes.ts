import type { FastifyInstance } from 'fastify';
import type { Database, Sql } from '../../foundation/database.js';
import {
  requireCommandAttribution,
  requireWorkspaceSelection,
  withPrincipal,
  type Principal,
} from '../../foundation/context.js';
import { ApiError } from '../../foundation/errors.js';
import {
  bearerCredential,
  deterministicId,
} from '../../foundation/identity.js';
import {
  collectionSchemaOf,
  decodeCursor,
  errorSchema,
  idempotencyKeySchema,
  limitOf,
  pageOf,
  pageQuerySchema,
  recordSchemaOf,
  uuidSchema,
} from '../../foundation/http.js';

type GroupKind =
  | 'study_circle'
  | 'exam_preparation'
  | 'tutoring'
  | 'project_team'
  | 'peer_learning';
type ClassPath = { classId: string };
type GroupPath = ClassPath & { groupId: string };
type RequestPath = ClassPath & { requestId: string };
type Page = { limit?: number; cursor?: string };
type Settings = {
  title: string;
  description: string;
  groupKind: GroupKind;
  capacity: number;
  idempotencyKey: string;
};
type Proposal = Settings & { enrollmentId: string };
type Update = Settings & { expectedRevision: number };
type Decision = {
  action: 'approve' | 'reject' | 'withdraw';
  reason: string;
  idempotencyKey: string;
};

interface RequestRow {
  request_id: string;
  enrollment_id: string;
  title: string;
  description: string;
  group_kind: GroupKind;
  capacity: number;
  state: 'requested' | 'approved' | 'rejected' | 'withdrawn';
  group_id: string | null;
  decision_reason: string | null;
}
interface DetailRow {
  group_id: string;
  class_id: string;
  title: string;
  description: string;
  group_kind: GroupKind;
  capacity: number;
  state: 'active' | 'closed';
  settings_revision: number;
  active_members: number;
  can_manage: boolean;
}
interface CalendarRow {
  calendar_id: string;
  name: string;
  timezone: string;
}
interface GuardianRow {
  member_id: string;
  group_id: string;
  enrollment_id: string;
  dependent_id: string;
  group_title: string;
  policy_version: string;
  consent_id: string | null;
  decision: 'granted' | 'denied' | 'revoked' | null;
  participation_allowed: boolean;
}

const text = { type: 'string' } as const;
const groupKind = {
  type: 'string',
  enum: [
    'study_circle',
    'exam_preparation',
    'tutoring',
    'project_team',
    'peer_learning',
  ],
} as const;
const settings = {
  title: { type: 'string', minLength: 1, maxLength: 160 },
  description: { type: 'string', maxLength: 4000 },
  groupKind,
  capacity: { type: 'integer', minimum: 1, maximum: 200 },
  idempotencyKey: idempotencyKeySchema,
} as const;
const classParams = recordSchemaOf({ classId: uuidSchema });
const groupParams = recordSchemaOf({ classId: uuidSchema, groupId: uuidSchema });
const requestParams = recordSchemaOf({
  classId: uuidSchema,
  requestId: uuidSchema,
});
const proposalProjection = recordSchemaOf({
  requestId: uuidSchema,
  enrollmentId: uuidSchema,
  title: text,
  description: text,
  groupKind,
  capacity: { type: 'integer' },
  state: {
    type: 'string',
    enum: ['requested', 'approved', 'rejected', 'withdrawn'],
  },
  groupId: { ...uuidSchema, nullable: true },
  decisionReason: { ...text, nullable: true },
});
const detailProjection = recordSchemaOf({
  groupId: uuidSchema,
  classId: uuidSchema,
  title: text,
  description: text,
  groupKind,
  capacity: { type: 'integer' },
  state: { type: 'string', enum: ['active', 'closed'] },
  settingsRevision: { type: 'integer' },
  activeMembers: { type: 'integer' },
  canManage: { type: 'boolean' },
});
const calendarProjection = recordSchemaOf({
  calendarId: uuidSchema,
  name: text,
  timezone: text,
});
const guardianProjection = recordSchemaOf({
  memberId: uuidSchema,
  groupId: uuidSchema,
  enrollmentId: uuidSchema,
  dependentId: uuidSchema,
  groupTitle: text,
  policyVersion: text,
  consentId: { ...uuidSchema, nullable: true },
  decision: {
    type: 'string',
    enum: ['granted', 'denied', 'revoked', null],
    nullable: true,
  },
  participationAllowed: { type: 'boolean' },
});
const errors = {
  400: errorSchema,
  401: errorSchema,
  403: errorSchema,
  404: errorSchema,
  409: errorSchema,
  422: errorSchema,
  503: errorSchema,
} as const;

function withActor<T>(
  database: Database,
  credential: string,
  readOnly: boolean,
  work: (sql: Sql, principal: Principal) => Promise<T>,
) {
  return withPrincipal(database, credential, readOnly, async (sql, principal) => {
    requireCommandAttribution(principal);
    requireWorkspaceSelection(principal);
    return work(sql, principal);
  });
}

function args(principal: Principal, classId: string) {
  return [principal.sessionId, principal.digest, classId] as const;
}

function pageInput(page: Page) {
  return {
    limit: limitOf(page.limit),
    after: page.cursor ? decodeCursor(page.cursor) : null,
  };
}

async function command(
  sql: Sql,
  statement: string,
  values: readonly unknown[],
  expectedId: string,
) {
  const result = await sql.query<{ id: string }>(statement, values);
  if (result.rows[0]?.id !== expectedId) {
    throw new ApiError(503, 'unavailable', 'Study group receipt unavailable.');
  }
}

export function createStudyGroupProposalService(database: Database) {
  return {
    list(credential: string, classId: string, page: Page) {
      return withActor(database, credential, true, async (sql, principal) => {
        const { limit, after } = pageInput(page);
        const result = await sql.query<RequestRow>(
          'SELECT * FROM becomuna_auth.list_study_group_creation_requests($1,$2,$3,$4,$5)',
          [...args(principal, classId), limit + 1, after],
        );
        const rows = result.rows.map((row) => ({
          requestId: row.request_id,
          enrollmentId: row.enrollment_id,
          title: row.title,
          description: row.description,
          groupKind: row.group_kind,
          capacity: row.capacity,
          state: row.state,
          groupId: row.group_id,
          decisionReason: row.decision_reason,
        }));
        return pageOf(rows, limit, (row) => row.requestId);
      });
    },
    request(credential: string, classId: string, body: Proposal) {
      return withActor(database, credential, false, async (sql, principal) => {
        const requestId = deterministicId([
          'study-group-creation-request',
          principal.actorPersonId,
          classId,
          body.idempotencyKey,
        ]);
        const event = deterministicId(['study-group-requested', requestId]);
        await command(
          sql,
          'SELECT becomuna_auth.request_study_group_creation($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) AS id',
          [
            ...args(principal, classId),
            body.enrollmentId,
            requestId,
            event,
            body.title,
            body.description,
            body.groupKind,
            body.capacity,
          ],
          requestId,
        );
        return { requestId };
      });
    },
    decide(credential: string, path: RequestPath, body: Decision) {
      return withActor(database, credential, false, async (sql, principal) => {
        const request = await sql.query<{
          request_id: string;
          enrollment_id: string;
          state: string;
        }>(
          'SELECT * FROM becomuna_auth.get_study_group_creation_request($1,$2,$3,$4)',
          [...args(principal, path.classId), path.requestId],
        );
        const row = request.rows[0];
        if (!row) {
          throw new ApiError(404, 'not_found', 'The resource was not found.');
        }
        const event = deterministicId([
          'study-group-proposal-decision',
          principal.actorPersonId,
          path.classId,
          path.requestId,
          body.idempotencyKey,
        ]);
        const groupId =
          body.action === 'approve'
            ? deterministicId(['study-group-approved', path.requestId])
            : null;
        const createEvent = groupId
          ? deterministicId(['study-group-created', groupId])
          : null;
        const memberId = groupId
          ? deterministicId([
              'study-group-member',
              groupId,
              row.enrollment_id,
            ])
          : null;
        const inviteEvent = memberId
          ? deterministicId(['study-group-proposal-invited', memberId])
          : null;
        await command(
          sql,
          'SELECT becomuna_auth.decide_study_group_creation($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) AS id',
          [
            ...args(principal, path.classId),
            path.requestId,
            event,
            body.action,
            body.reason,
            groupId,
            createEvent,
            memberId,
            inviteEvent,
          ],
          path.requestId,
        );
        return { requestId: path.requestId, groupId };
      });
    },
    detail(credential: string, path: GroupPath) {
      return withActor(database, credential, true, async (sql, principal) => {
        const result = await sql.query<DetailRow>(
          'SELECT * FROM becomuna_auth.get_study_group_detail($1,$2,$3,$4)',
          [...args(principal, path.classId), path.groupId],
        );
        const row = result.rows[0];
        if (!row) {
          throw new ApiError(404, 'not_found', 'The resource was not found.');
        }
        return {
          groupId: row.group_id,
          classId: row.class_id,
          title: row.title,
          description: row.description,
          groupKind: row.group_kind,
          capacity: row.capacity,
          state: row.state,
          settingsRevision: row.settings_revision,
          activeMembers: row.active_members,
          canManage: row.can_manage,
        };
      });
    },
    update(credential: string, path: GroupPath, body: Update) {
      return withActor(database, credential, false, async (sql, principal) => {
        const event = deterministicId([
          'study-group-settings',
          principal.actorPersonId,
          path.classId,
          path.groupId,
          body.idempotencyKey,
        ]);
        await command(
          sql,
          'SELECT becomuna_auth.update_study_group_settings($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) AS id',
          [
            ...args(principal, path.classId),
            path.groupId,
            event,
            body.expectedRevision,
            body.title,
            body.description,
            body.groupKind,
            body.capacity,
          ],
          path.groupId,
        );
        return { groupId: path.groupId };
      });
    },
    calendars(credential: string, classId: string, page: Page) {
      return withActor(database, credential, true, async (sql, principal) => {
        const { limit, after } = pageInput(page);
        const result = await sql.query<CalendarRow>(
          'SELECT * FROM becomuna_auth.list_study_group_calendars($1,$2,$3,$4,$5)',
          [...args(principal, classId), limit + 1, after],
        );
        const rows = result.rows.map((row) => ({
          calendarId: row.calendar_id,
          name: row.name,
          timezone: row.timezone,
        }));
        return pageOf(rows, limit, (row) => row.calendarId);
      });
    },
    guardianConsents(credential: string, classId: string, page: Page) {
      return withActor(database, credential, true, async (sql, principal) => {
        const { limit, after } = pageInput(page);
        const result = await sql.query<GuardianRow>(
          'SELECT * FROM becomuna_auth.list_study_group_guardian_consents($1,$2,$3,$4,$5)',
          [...args(principal, classId), limit + 1, after],
        );
        const rows = result.rows.map((row) => ({
          memberId: row.member_id,
          groupId: row.group_id,
          enrollmentId: row.enrollment_id,
          dependentId: row.dependent_id,
          groupTitle: row.group_title,
          policyVersion: row.policy_version,
          consentId: row.consent_id,
          decision: row.decision,
          participationAllowed: row.participation_allowed,
        }));
        return pageOf(rows, limit, (row) => row.memberId);
      });
    },
  };
}

export function registerStudyGroupProposalRoutes(
  app: FastifyInstance,
  database: Database,
): void {
  const service = createStudyGroupProposalService(database);
  const prefix = '/api/v1/classes/:classId';
  const shared = { tags: ['Learning'], security: [{ bearerAuth: [] }] };
  app.get(
    `${prefix}/study-group-creation-requests`,
    {
      schema: {
        ...shared,
        operationId: 'listStudyGroupCreationRequests',
        params: classParams,
        querystring: pageQuerySchema,
        response: { 200: collectionSchemaOf(proposalProjection), ...errors },
      },
    },
    async (request) =>
      service.list(
        bearerCredential(request.headers.authorization),
        (request.params as ClassPath).classId,
        request.query as Page,
      ),
  );
  app.post(
    `${prefix}/study-group-creation-requests`,
    {
      schema: {
        ...shared,
        operationId: 'requestStudyGroupCreation',
        params: classParams,
        body: recordSchemaOf({ ...settings, enrollmentId: uuidSchema }),
        response: { 200: recordSchemaOf({ requestId: uuidSchema }), ...errors },
      },
    },
    async (request) =>
      service.request(
        bearerCredential(request.headers.authorization),
        (request.params as ClassPath).classId,
        request.body as Proposal,
      ),
  );
  app.post(
    `${prefix}/study-group-creation-requests/:requestId/decision`,
    {
      schema: {
        ...shared,
        operationId: 'decideStudyGroupCreation',
        params: requestParams,
        body: recordSchemaOf({
          action: { type: 'string', enum: ['approve', 'reject', 'withdraw'] },
          reason: { type: 'string', minLength: 1, maxLength: 1000 },
          idempotencyKey: idempotencyKeySchema,
        }),
        response: {
          200: recordSchemaOf({
            requestId: uuidSchema,
            groupId: { ...uuidSchema, nullable: true },
          }),
          ...errors,
        },
      },
    },
    async (request) =>
      service.decide(
        bearerCredential(request.headers.authorization),
        request.params as RequestPath,
        request.body as Decision,
      ),
  );
  app.get(
    `${prefix}/study-groups/:groupId`,
    {
      schema: {
        ...shared,
        operationId: 'getStudyGroupDetail',
        params: groupParams,
        response: { 200: detailProjection, ...errors },
      },
    },
    async (request) =>
      service.detail(
        bearerCredential(request.headers.authorization),
        request.params as GroupPath,
      ),
  );
  app.put(
    `${prefix}/study-groups/:groupId/settings`,
    {
      schema: {
        ...shared,
        operationId: 'updateStudyGroupSettings',
        params: groupParams,
        body: recordSchemaOf({
          ...settings,
          expectedRevision: { type: 'integer', minimum: 1 },
        }),
        response: { 200: recordSchemaOf({ groupId: uuidSchema }), ...errors },
      },
    },
    async (request) =>
      service.update(
        bearerCredential(request.headers.authorization),
        request.params as GroupPath,
        request.body as Update,
      ),
  );
  app.get(
    `${prefix}/study-group-calendars`,
    {
      schema: {
        ...shared,
        operationId: 'listStudyGroupCalendars',
        params: classParams,
        querystring: pageQuerySchema,
        response: { 200: collectionSchemaOf(calendarProjection), ...errors },
      },
    },
    async (request) =>
      service.calendars(
        bearerCredential(request.headers.authorization),
        (request.params as ClassPath).classId,
        request.query as Page,
      ),
  );
  app.get(
    `${prefix}/study-group-guardian-consents`,
    {
      schema: {
        ...shared,
        operationId: 'listStudyGroupGuardianConsents',
        params: classParams,
        querystring: pageQuerySchema,
        response: { 200: collectionSchemaOf(guardianProjection), ...errors },
      },
    },
    async (request) =>
      service.guardianConsents(
        bearerCredential(request.headers.authorization),
        (request.params as ClassPath).classId,
        request.query as Page,
      ),
  );
}
