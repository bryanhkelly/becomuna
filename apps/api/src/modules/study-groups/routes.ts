import type { FastifyInstance } from 'fastify';
import type { Database, Sql } from '../../foundation/database.js';
import {
  classInWorkspace,
  classScope,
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
import { registerStudyGroupCollaborationRoutes } from './collaboration-routes.js';
import { registerStudyGroupProposalRoutes } from './proposal-routes.js';

// Registration intentionally gated on the canonical study-group migration.
// This module does not access group tables or create an alternate API.
interface GroupRow {
  group_id: string;
  class_id: string;
  title: string;
  state: 'active' | 'closed';
  own_member_id: string | null;
  can_manage: boolean;
}

type Page = { limit?: number; cursor?: string };
type Create = { title: string; idempotencyKey: string };
type Close = { reason: string; idempotencyKey: string };

type MembershipState = 'invited' | 'active' | 'left' | 'revoked' | 'declined';
type MembershipAction = 'invite' | 'accept' | 'decline' | 'leave' | 'revoke';
type MembershipCommand = {
  enrollmentId: string;
  memberId?: string;
  action: MembershipAction;
  idempotencyKey: string;
};

interface MembershipRow {
  member_id: string;
  group_id: string;
  enrollment_id: string;
  state: MembershipState;
}

interface InvitationRow {
  member_id: string;
  group_id: string;
  enrollment_id: string;
  title: string;
}

const membershipProjection = recordSchemaOf({
  memberId: uuidSchema,
  groupId: uuidSchema,
  enrollmentId: uuidSchema,
  state: {
    type: 'string',
    enum: ['invited', 'active', 'left', 'revoked', 'declined'],
  },
});
const invitationProjection = recordSchemaOf({
  memberId: uuidSchema,
  groupId: uuidSchema,
  enrollmentId: uuidSchema,
  title: { type: 'string' },
});
const membershipReceipt = recordSchemaOf({ memberId: uuidSchema });

const groupProjection = recordSchemaOf({
  groupId: uuidSchema,
  classId: uuidSchema,
  title: { type: 'string' },
  state: { type: 'string', enum: ['active', 'closed'] },
  ownMemberId: { ...uuidSchema, nullable: true },
  canManage: { type: 'boolean' },
});
const groupReceipt = recordSchemaOf({ groupId: uuidSchema });
const classParams = recordSchemaOf({ classId: uuidSchema });
const groupParams = recordSchemaOf({
  classId: uuidSchema,
  groupId: uuidSchema,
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

async function assertClassContext(
  sql: Sql,
  principal: Principal,
  classId: string,
  write: boolean,
): Promise<void> {
  requireCommandAttribution(principal);
  requireWorkspaceSelection(principal);
  const scope = await classScope(sql, classId);
  if (
    !scope ||
    !classInWorkspace(principal, scope) ||
    (write ? !scope.as_teacher : !scope.as_teacher && !scope.as_learner)
  ) {
    throw new ApiError(404, 'not_found', 'The resource was not found.');
  }
}

function project(row: GroupRow) {
  return {
    groupId: row.group_id,
    classId: row.class_id,
    title: row.title,
    state: row.state,
    ownMemberId: row.own_member_id,
    canManage: row.can_manage,
  };
}

function receipt(rows: { id: string }[], groupId: string) {
  if (rows[0]?.id !== groupId) {
    throw new ApiError(503, 'unavailable', 'Study group receipt unavailable.');
  }
  return { groupId };
}

export function createStudyGroupService(database: Database) {
  return {
    list(credential: string, classId: string, page: Page) {
      return withPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          await assertClassContext(sql, principal, classId, false);
          const limit = limitOf(page.limit);
          const after = page.cursor ? decodeCursor(page.cursor) : null;
          const result = await sql.query<GroupRow>(
            'SELECT * FROM becomuna_auth.list_class_study_groups($1,$2,$3,$4,$5)',
            [principal.sessionId, principal.digest, classId, limit + 1, after],
          );
          return pageOf(result.rows.map(project), limit, (row) => row.groupId);
        },
      );
    },
    create(credential: string, classId: string, body: Create) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          await assertClassContext(sql, principal, classId, true);
          const parts = [principal.actorPersonId, classId, body.idempotencyKey];
          const groupId = deterministicId(['study-group', ...parts]);
          const eventId = deterministicId(['study-group-created', ...parts]);
          const result = await sql.query<{ id: string }>(
            'SELECT becomuna_auth.create_class_study_group($1,$2,$3,$4,$5,$6) AS id',
            [
              principal.sessionId,
              principal.digest,
              classId,
              groupId,
              eventId,
              body.title,
            ],
          );
          return receipt(result.rows, groupId);
        },
      );
    },
    memberships(
      credential: string,
      classId: string,
      groupId: string,
      page: Page,
    ) {
      return withPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          await assertClassContext(sql, principal, classId, false);
          const limit = limitOf(page.limit);
          const after = page.cursor ? decodeCursor(page.cursor) : null;
          const result = await sql.query<MembershipRow>(
            'SELECT * FROM becomuna_auth.list_study_group_memberships($1,$2,$3,$4,$5,$6)',
            [
              principal.sessionId,
              principal.digest,
              classId,
              groupId,
              limit + 1,
              after,
            ],
          );
          const items = result.rows.map((row) => ({
            memberId: row.member_id,
            groupId: row.group_id,
            enrollmentId: row.enrollment_id,
            state: row.state,
          }));
          return pageOf(items, limit, (row) => row.memberId);
        },
      );
    },
    invitations(credential: string, classId: string, page: Page) {
      return withPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          await assertClassContext(sql, principal, classId, false);
          const limit = limitOf(page.limit);
          const after = page.cursor ? decodeCursor(page.cursor) : null;
          const result = await sql.query<InvitationRow>(
            'SELECT * FROM becomuna_auth.list_my_study_group_invitations($1,$2,$3,$4,$5)',
            [principal.sessionId, principal.digest, classId, limit + 1, after],
          );
          const items = result.rows.map((row) => ({
            memberId: row.member_id,
            groupId: row.group_id,
            enrollmentId: row.enrollment_id,
            title: row.title,
          }));
          return pageOf(items, limit, (row) => row.memberId);
        },
      );
    },
    membershipAction(
      credential: string,
      classId: string,
      groupId: string,
      body: MembershipCommand,
    ) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          const staff = body.action === 'invite' || body.action === 'revoke';
          await assertClassContext(sql, principal, classId, staff);
          if (body.action !== 'invite' && !body.memberId) {
            throw new ApiError(
              400,
              'invalid_request',
              'The membership identity is required.',
            );
          }
          const memberId =
            body.memberId ??
            deterministicId(['study-group-member', groupId, body.enrollmentId]);
          const eventId = deterministicId([
            'study-group-membership',
            principal.actorPersonId,
            classId,
            groupId,
            body.idempotencyKey,
          ]);
          const result = await sql.query<{ id: string }>(
            'SELECT becomuna_auth.study_group_membership_action($1,$2,$3,$4,$5,$6,$7,$8) AS id',
            [
              principal.sessionId,
              principal.digest,
              classId,
              groupId,
              body.enrollmentId,
              memberId,
              eventId,
              body.action,
            ],
          );
          if (result.rows[0]?.id !== memberId) {
            throw new ApiError(
              503,
              'unavailable',
              'Study group membership receipt unavailable.',
            );
          }
          return { memberId };
        },
      );
    },
    close(credential: string, classId: string, groupId: string, body: Close) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          await assertClassContext(sql, principal, classId, true);
          const eventId = deterministicId([
            'study-group-closed',
            principal.actorPersonId,
            classId,
            groupId,
            body.idempotencyKey,
          ]);
          const result = await sql.query<{ id: string }>(
            'SELECT becomuna_auth.close_class_study_group($1,$2,$3,$4,$5,$6) AS id',
            [
              principal.sessionId,
              principal.digest,
              classId,
              groupId,
              eventId,
              body.reason,
            ],
          );
          return receipt(result.rows, groupId);
        },
      );
    },
  };
}

export function registerStudyGroupRoutes(
  app: FastifyInstance,
  database: Database,
): void {
  const service = createStudyGroupService(database);
  app.get(
    '/api/v1/classes/:classId/study-groups',
    {
      schema: {
        operationId: 'listClassStudyGroups',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: classParams,
        querystring: pageQuerySchema,
        response: { 200: collectionSchemaOf(groupProjection), ...errors },
      },
    },
    async (request) =>
      service.list(
        bearerCredential(request.headers.authorization),
        (request.params as { classId: string }).classId,
        request.query as Page,
      ),
  );
  app.post(
    '/api/v1/classes/:classId/study-groups',
    {
      schema: {
        operationId: 'createClassStudyGroup',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: classParams,
        body: recordSchemaOf({
          title: { type: 'string', minLength: 1, maxLength: 160 },
          idempotencyKey: idempotencyKeySchema,
        }),
        response: { 200: groupReceipt, ...errors },
      },
    },
    async (request) =>
      service.create(
        bearerCredential(request.headers.authorization),
        (request.params as { classId: string }).classId,
        request.body as Create,
      ),
  );
  app.post(
    '/api/v1/classes/:classId/study-groups/:groupId/closure',
    {
      schema: {
        operationId: 'closeClassStudyGroup',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: groupParams,
        body: recordSchemaOf({
          reason: { type: 'string', minLength: 1, maxLength: 1000 },
          idempotencyKey: idempotencyKeySchema,
        }),
        response: { 200: groupReceipt, ...errors },
      },
    },
    async (request) => {
      const { classId, groupId } = request.params as {
        classId: string;
        groupId: string;
      };
      return service.close(
        bearerCredential(request.headers.authorization),
        classId,
        groupId,
        request.body as Close,
      );
    },
  );
  app.get(
    '/api/v1/classes/:classId/study-group-invitations',
    {
      schema: {
        operationId: 'listMyStudyGroupInvitations',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: classParams,
        querystring: pageQuerySchema,
        response: { 200: collectionSchemaOf(invitationProjection), ...errors },
      },
    },
    async (request) =>
      service.invitations(
        bearerCredential(request.headers.authorization),
        (request.params as { classId: string }).classId,
        request.query as Page,
      ),
  );
  app.get(
    '/api/v1/classes/:classId/study-groups/:groupId/memberships',
    {
      schema: {
        operationId: 'listStudyGroupMemberships',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: groupParams,
        querystring: pageQuerySchema,
        response: { 200: collectionSchemaOf(membershipProjection), ...errors },
      },
    },
    async (request) => {
      const { classId, groupId } = request.params as {
        classId: string;
        groupId: string;
      };
      return service.memberships(
        bearerCredential(request.headers.authorization),
        classId,
        groupId,
        request.query as Page,
      );
    },
  );
  app.post(
    '/api/v1/classes/:classId/study-groups/:groupId/membership-actions',
    {
      schema: {
        operationId: 'applyStudyGroupMembershipAction',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: groupParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['enrollmentId', 'action', 'idempotencyKey'],
          properties: {
            enrollmentId: uuidSchema,
            memberId: uuidSchema,
            action: {
              type: 'string',
              enum: ['invite', 'accept', 'decline', 'leave', 'revoke'],
            },
            idempotencyKey: idempotencyKeySchema,
          },
        },
        response: { 200: membershipReceipt, ...errors },
      },
    },
    async (request) => {
      const { classId, groupId } = request.params as {
        classId: string;
        groupId: string;
      };
      return service.membershipAction(
        bearerCredential(request.headers.authorization),
        classId,
        groupId,
        request.body as MembershipCommand,
      );
    },
  );
  registerStudyGroupCollaborationRoutes(app, database);
  registerStudyGroupProposalRoutes(app, database);
}
