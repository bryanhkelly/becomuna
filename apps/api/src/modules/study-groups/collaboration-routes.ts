import type { FastifyInstance } from 'fastify';
import type { Database } from '../../foundation/database.js';
import { type Principal } from '../../foundation/context.js';
import {
  bearerCredential,
  deterministicId,
} from '../../foundation/identity.js';
import {
  collectionSchemaOf,
  errorSchema,
  idempotencyKeySchema,
  instant,
  pageInput,
  pageOf,
  pageQuerySchema,
  recordSchemaOf,
  uuidSchema,
} from '../../foundation/http.js';
import type { SchemaTypes } from '../../foundation/schema-types.js';
import {
  command,
  policyTextAvailable,
  requirePolicyText,
  withActor,
} from './commands.js';

type GroupPath = { classId: string; groupId: string };
type OccurrencePath = GroupPath & { occurrenceId: string };
type PostPath = GroupPath & { postId: string };
type Page = { limit?: number; cursor?: string };
type Schedule = {
  calendarId: string;
  title: string;
  agenda?: string;
  startsAt: string;
  endsAt: string;
  idempotencyKey: string;
};
type SessionChange = {
  expectedHead: string;
  action: 'reschedule' | 'cancel' | 'complete';
  startsAt?: string;
  endsAt?: string;
  reason: string;
  idempotencyKey: string;
};
type Post = { body: string; idempotencyKey: string };
type Hide = { reason: string; idempotencyKey: string };
type Attendance = {
  memberId: string;
  attendanceId?: string;
  expectedRevision: number;
  state: 'present' | 'absent' | 'excused';
  reason?: string;
  idempotencyKey: string;
};
type GuardianConsent = {
  enrollmentId: string;
  expectedHead?: string;
  policyVersion: string;
  policyDigest?: string;
  decision: 'granted' | 'revoked';
  idempotencyKey: string;
};
type PolicyPublication = {
  policyVersion: string;
  policyText: string;
  idempotencyKey: string;
};
type PolicyBinding = { consentScopeId: string; idempotencyKey: string };

interface SessionRow {
  session_id: string;
  event_id: string;
  title: string;
  agenda: string | null;
  starts_at: Date;
  ends_at: Date;
  state: 'scheduled' | 'cancelled' | 'completed';
  timezone: string;
  head_event_id: string | null;
}
interface PostRow {
  post_id: string;
  author_name: string;
  is_own: boolean;
  body: string;
  created_at: Date;
  hidden: boolean;
}
interface PolicyRow {
  policy_id: string;
  title: string;
  policy_text: string | null;
  text_digest: string | null;
  published_at: Date;
  active_groups: number;
}
interface HistoryRow {
  consent_id: string;
  policy_version: string;
  policy_text: string | null;
  text_digest: string | null;
  decision: 'granted' | 'denied' | 'revoked';
  recorded_at: Date;
  is_current: boolean;
  decided_by_me: boolean;
}
interface AttendanceRow {
  attendance_id: string;
  session_id: string;
  member_id: string;
  state: 'present' | 'absent' | 'excused';
  revision: number;
}

const groupParams = recordSchemaOf({
  classId: uuidSchema,
  groupId: uuidSchema,
});
const occurrenceParams = recordSchemaOf({
  classId: uuidSchema,
  groupId: uuidSchema,
  occurrenceId: uuidSchema,
});
const postParams = recordSchemaOf({
  classId: uuidSchema,
  groupId: uuidSchema,
  postId: uuidSchema,
});
const text = { type: 'string' } as const;
const nullableText = { ...text, nullable: true } as const;
const timestamp = { type: 'string', format: 'date-time' } as const;
const reasonSchema = { type: 'string', minLength: 1, maxLength: 1000 } as const;
const sessionProjection = recordSchemaOf({
  occurrenceId: uuidSchema,
  eventId: uuidSchema,
  title: text,
  agenda: nullableText,
  startsAt: timestamp,
  endsAt: timestamp,
  state: { type: 'string', enum: ['scheduled', 'cancelled', 'completed'] },
  timezone: text,
  headEventId: { ...uuidSchema, nullable: true },
});
const postProjection = recordSchemaOf({
  postId: uuidSchema,
  authorName: text,
  isOwn: { type: 'boolean' },
  body: text,
  createdAt: timestamp,
  hidden: { type: 'boolean' },
});
const attendanceProjection = recordSchemaOf({
  attendanceId: uuidSchema,
  occurrenceId: uuidSchema,
  memberId: uuidSchema,
  state: { type: 'string', enum: ['present', 'absent', 'excused'] },
  revision: { type: 'integer', minimum: 1 },
});
const policyProjection = recordSchemaOf({
  policyId: uuidSchema,
  policyVersion: text,
  policyText: nullableText,
  policyDigest: nullableText,
  publishedAt: timestamp,
  activeGroups: { type: 'integer', minimum: 0 },
});
const historyProjection = recordSchemaOf({
  consentId: uuidSchema,
  policyVersion: text,
  policyText: nullableText,
  policyDigest: nullableText,
  decision: { type: 'string', enum: ['granted', 'denied', 'revoked'] },
  recordedAt: timestamp,
  isCurrent: { type: 'boolean' },
  decidedByMe: { type: 'boolean' },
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

// All subject, membership, class, workspace and guardian policy decisions are
// enforced again by restricted SQL commands. Guardian consent must not pretend
// that the guardian is the learner or require a learner class assignment.
function args(principal: Principal, path: GroupPath) {
  return [
    principal.sessionId,
    principal.digest,
    path.classId,
    path.groupId,
  ] as const;
}

function eventId(
  principal: Principal,
  path: GroupPath,
  purpose: string,
  key: string,
) {
  return deterministicId([
    purpose,
    principal.actorPersonId,
    path.classId,
    path.groupId,
    key,
  ]);
}

export function createStudyGroupCollaborationService(database: Database) {
  return {
    sessions(credential: string, path: GroupPath, page: Page) {
      return withActor(database, credential, true, async (sql, principal) => {
        const { limit, fetchLimit, after } = pageInput(page);
        const result = await sql.query<SessionRow>(
          'SELECT * FROM becomuna_auth.list_study_group_sessions($1,$2,$3,$4,$5,$6)',
          [...args(principal, path), fetchLimit, after],
        );
        const rows = result.rows.map((row) => ({
          occurrenceId: row.session_id,
          eventId: row.event_id,
          title: row.title,
          agenda: row.agenda,
          startsAt: instant(row.starts_at),
          endsAt: instant(row.ends_at),
          state: row.state,
          timezone: row.timezone,
          headEventId: row.head_event_id,
        }));
        return pageOf(rows, limit, (row) => row.occurrenceId);
      });
    },
    schedule(credential: string, path: GroupPath, body: Schedule) {
      return withActor(database, credential, false, async (sql, principal) => {
        const occurrenceId = eventId(
          principal,
          path,
          'study-group-occurrence',
          body.idempotencyKey,
        );
        const calendarEventId = deterministicId([
          'study-group-calendar-event',
          occurrenceId,
        ]);
        const head = deterministicId(['study-group-scheduled', occurrenceId]);
        await command(
          sql,
          'SELECT becomuna_auth.schedule_study_group_session($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) AS id',
          [
            ...args(principal, path),
            body.calendarId,
            occurrenceId,
            calendarEventId,
            head,
            body.title,
            body.agenda ?? null,
            body.startsAt,
            body.endsAt,
          ],
          occurrenceId,
        );
        return { occurrenceId };
      });
    },
    changeSession(
      credential: string,
      path: OccurrencePath,
      body: SessionChange,
    ) {
      return withActor(database, credential, false, async (sql, principal) => {
        const head = eventId(
          principal,
          path,
          'study-group-session-change',
          body.idempotencyKey,
        );
        await command(
          sql,
          'SELECT becomuna_auth.change_study_group_session($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) AS id',
          [
            ...args(principal, path),
            path.occurrenceId,
            head,
            body.expectedHead,
            body.action,
            body.startsAt ?? null,
            body.endsAt ?? null,
            body.reason,
          ],
          path.occurrenceId,
        );
        return { occurrenceId: path.occurrenceId };
      });
    },
    posts(credential: string, path: GroupPath, page: Page) {
      return withActor(database, credential, true, async (sql, principal) => {
        const { limit, fetchLimit, after } = pageInput(page);
        const result = await sql.query<PostRow>(
          'SELECT * FROM becomuna_auth.list_study_group_posts($1,$2,$3,$4,$5,$6)',
          [...args(principal, path), fetchLimit, after],
        );
        const rows = result.rows.map((row) => ({
          postId: row.post_id,
          authorName: row.author_name,
          isOwn: row.is_own,
          body: row.body,
          createdAt: instant(row.created_at),
          hidden: row.hidden,
        }));
        return pageOf(rows, limit, (row) => row.postId);
      });
    },
    post(credential: string, path: GroupPath, body: Post) {
      return withActor(database, credential, false, async (sql, principal) => {
        const postId = eventId(
          principal,
          path,
          'study-group-post',
          body.idempotencyKey,
        );
        const event = deterministicId(['study-group-post-created', postId]);
        await command(
          sql,
          'SELECT becomuna_auth.create_study_group_post($1,$2,$3,$4,$5,$6,$7) AS id',
          [...args(principal, path), postId, event, body.body],
          postId,
        );
        return { postId };
      });
    },
    hide(credential: string, path: PostPath, body: Hide) {
      return withActor(database, credential, false, async (sql, principal) => {
        const event = eventId(
          principal,
          path,
          'study-group-post-hidden',
          body.idempotencyKey,
        );
        await command(
          sql,
          'SELECT becomuna_auth.hide_study_group_post($1,$2,$3,$4,$5,$6,$7) AS id',
          [...args(principal, path), path.postId, event, body.reason],
          path.postId,
        );
        return { postId: path.postId };
      });
    },
    attendance(credential: string, path: OccurrencePath, page: Page) {
      return withActor(database, credential, true, async (sql, principal) => {
        const { limit, fetchLimit, after } = pageInput(page);
        const result = await sql.query<AttendanceRow>(
          'SELECT * FROM becomuna_auth.list_study_group_attendance($1,$2,$3,$4,$5,$6,$7)',
          [...args(principal, path), path.occurrenceId, fetchLimit, after],
        );
        const rows = result.rows.map((row) => ({
          attendanceId: row.attendance_id,
          occurrenceId: row.session_id,
          memberId: row.member_id,
          state: row.state,
          revision: row.revision,
        }));
        return pageOf(rows, limit, (row) => row.attendanceId);
      });
    },
    recordAttendance(
      credential: string,
      path: OccurrencePath,
      body: Attendance,
    ) {
      return withActor(database, credential, false, async (sql, principal) => {
        const attendanceId =
          body.attendanceId ??
          deterministicId([
            'study-group-attendance',
            path.occurrenceId,
            body.memberId,
          ]);
        const event = eventId(
          principal,
          path,
          'study-group-attendance-recorded',
          body.idempotencyKey,
        );
        await command(
          sql,
          'SELECT becomuna_auth.record_study_group_attendance($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) AS id',
          [
            ...args(principal, path),
            path.occurrenceId,
            body.memberId,
            attendanceId,
            event,
            body.expectedRevision,
            body.state,
            body.reason ?? null,
          ],
          attendanceId,
        );
        return { attendanceId };
      });
    },
    /** An organization manager gives a class's study groups their policy. */
    publishPolicy(
      credential: string,
      classId: string,
      body: PolicyPublication,
    ) {
      return withActor(database, credential, false, async (sql, principal) => {
        await requirePolicyText(sql);
        const policyId = deterministicId([
          'study-group-participation-policy',
          principal.actorPersonId,
          classId,
          body.idempotencyKey,
        ]);
        await command(
          sql,
          'SELECT becomuna_auth.publish_study_group_policy($1,$2,$3,$4,$5,$6) AS id',
          [
            principal.sessionId,
            principal.digest,
            classId,
            policyId,
            body.policyVersion,
            body.policyText,
          ],
          policyId,
        );
        return { policyId };
      });
    },
    /** What a manager published for a class, newest first. */
    policies(credential: string, classId: string) {
      return withActor(database, credential, true, async (sql, principal) => {
        await requirePolicyText(sql);
        const result = await sql.query<PolicyRow>(
          'SELECT * FROM becomuna_auth.list_study_group_policies($1,$2,$3)',
          [principal.sessionId, principal.digest, classId],
        );
        return {
          items: result.rows.map((row) => ({
            policyId: row.policy_id,
            policyVersion: row.title,
            policyText: row.policy_text,
            policyDigest: row.text_digest,
            publishedAt: instant(row.published_at),
            activeGroups: row.active_groups,
          })),
        };
      });
    },
    /** A guardian's record of what was decided for a child in a class. */
    consentHistory(credential: string, classId: string, dependentId: string) {
      return withActor(database, credential, true, async (sql, principal) => {
        await requirePolicyText(sql);
        const result = await sql.query<HistoryRow>(
          'SELECT * FROM becomuna_auth.list_study_group_consent_history($1,$2,$3,$4)',
          [principal.sessionId, principal.digest, classId, dependentId],
        );
        return {
          items: result.rows.map((row) => ({
            consentId: row.consent_id,
            policyVersion: row.policy_version,
            policyText: row.policy_text,
            policyDigest: row.text_digest,
            decision: row.decision,
            recordedAt: instant(row.recorded_at),
            isCurrent: row.is_current,
            decidedByMe: row.decided_by_me,
          })),
        };
      });
    },
    bindPolicy(credential: string, path: GroupPath, body: PolicyBinding) {
      return withActor(database, credential, false, async (sql, principal) => {
        const event = eventId(
          principal,
          path,
          'study-group-policy-bound',
          body.idempotencyKey,
        );
        await command(
          sql,
          'SELECT becomuna_auth.bind_study_group_consent_scope($1,$2,$3,$4,$5,$6) AS id',
          [...args(principal, path), body.consentScopeId, event],
          path.groupId,
        );
        return { groupId: path.groupId };
      });
    },
    consent(credential: string, path: GroupPath, body: GuardianConsent) {
      return withActor(database, credential, false, async (sql, principal) => {
        const consentId = eventId(
          principal,
          path,
          'study-group-guardian-consent',
          body.idempotencyKey,
        );
        // Until 0252 is applied, a policy is only a name.
        const agreesToText = await policyTextAvailable(sql);
        await command(
          sql,
          `SELECT becomuna_auth.${agreesToText ? 'decide_study_group_participation' : 'record_study_group_guardian_consent'}($1,$2,$3,$4,$5,$6,$7,$8,$9) AS id`,
          [
            ...args(principal, path),
            body.enrollmentId,
            consentId,
            body.expectedHead ?? null,
            agreesToText ? (body.policyDigest ?? null) : body.policyVersion,
            body.decision,
          ],
          consentId,
        );
        return { consentId };
      });
    },
  };
}

// Registered through the Study Groups module once the canonical migration and
// generated SDK are accepted. No alternate server or direct table access.
export function registerStudyGroupCollaborationRoutes(
  server: FastifyInstance,
  database: Database,
): void {
  const app = server.withTypeProvider<SchemaTypes>();
  const service = createStudyGroupCollaborationService(database);
  const prefix = '/api/v1/classes/:classId/study-groups/:groupId';
  const shared = {
    tags: ['Learning'],
    security: [{ bearerAuth: [] }],
  };
  app.get(
    `${prefix}/sessions`,
    {
      schema: {
        ...shared,
        operationId: 'listStudyGroupSessions',
        params: groupParams,
        querystring: pageQuerySchema,
        response: { 200: collectionSchemaOf(sessionProjection), ...errors },
      },
    },
    async (request) =>
      service.sessions(
        bearerCredential(request.headers.authorization),
        request.params,
        request.query,
      ),
  );
  app.post(
    `${prefix}/sessions`,
    {
      schema: {
        ...shared,
        operationId: 'scheduleStudyGroupSession',
        params: groupParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'calendarId',
            'title',
            'startsAt',
            'endsAt',
            'idempotencyKey',
          ],
          properties: {
            calendarId: uuidSchema,
            title: { type: 'string', minLength: 1, maxLength: 160 },
            agenda: { type: 'string', maxLength: 4000 },
            startsAt: timestamp,
            endsAt: timestamp,
            idempotencyKey: idempotencyKeySchema,
          },
        },
        response: {
          200: recordSchemaOf({ occurrenceId: uuidSchema }),
          ...errors,
        },
      },
    },
    async (request) =>
      service.schedule(
        bearerCredential(request.headers.authorization),
        request.params,
        request.body,
      ),
  );
  app.post(
    `${prefix}/sessions/:occurrenceId/transitions`,
    {
      schema: {
        ...shared,
        operationId: 'transitionStudyGroupSession',
        params: occurrenceParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['expectedHead', 'action', 'reason', 'idempotencyKey'],
          properties: {
            expectedHead: uuidSchema,
            action: {
              type: 'string',
              enum: ['reschedule', 'cancel', 'complete'],
            },
            startsAt: timestamp,
            endsAt: timestamp,
            reason: reasonSchema,
            idempotencyKey: idempotencyKeySchema,
          },
        },
        response: {
          200: recordSchemaOf({ occurrenceId: uuidSchema }),
          ...errors,
        },
      },
    },
    async (request) =>
      service.changeSession(
        bearerCredential(request.headers.authorization),
        request.params,
        request.body,
      ),
  );
  app.get(
    `${prefix}/posts`,
    {
      schema: {
        ...shared,
        operationId: 'listStudyGroupPosts',
        params: groupParams,
        querystring: pageQuerySchema,
        response: { 200: collectionSchemaOf(postProjection), ...errors },
      },
    },
    async (request) =>
      service.posts(
        bearerCredential(request.headers.authorization),
        request.params,
        request.query,
      ),
  );
  app.post(
    `${prefix}/posts`,
    {
      schema: {
        ...shared,
        operationId: 'createStudyGroupPost',
        params: groupParams,
        body: recordSchemaOf({
          body: { type: 'string', minLength: 1, maxLength: 4000 },
          idempotencyKey: idempotencyKeySchema,
        }),
        response: { 200: recordSchemaOf({ postId: uuidSchema }), ...errors },
      },
    },
    async (request) =>
      service.post(
        bearerCredential(request.headers.authorization),
        request.params,
        request.body,
      ),
  );
  app.post(
    `${prefix}/posts/:postId/moderation`,
    {
      schema: {
        ...shared,
        operationId: 'hideStudyGroupPost',
        params: postParams,
        body: recordSchemaOf({
          reason: reasonSchema,
          idempotencyKey: idempotencyKeySchema,
        }),
        response: { 200: recordSchemaOf({ postId: uuidSchema }), ...errors },
      },
    },
    async (request) =>
      service.hide(
        bearerCredential(request.headers.authorization),
        request.params,
        request.body,
      ),
  );
  app.get(
    `${prefix}/sessions/:occurrenceId/attendance`,
    {
      schema: {
        ...shared,
        operationId: 'listStudyGroupAttendance',
        params: occurrenceParams,
        querystring: pageQuerySchema,
        response: { 200: collectionSchemaOf(attendanceProjection), ...errors },
      },
    },
    async (request) =>
      service.attendance(
        bearerCredential(request.headers.authorization),
        request.params,
        request.query,
      ),
  );
  app.post(
    `${prefix}/sessions/:occurrenceId/attendance`,
    {
      schema: {
        ...shared,
        operationId: 'recordStudyGroupAttendance',
        params: occurrenceParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['memberId', 'expectedRevision', 'state', 'idempotencyKey'],
          properties: {
            memberId: uuidSchema,
            attendanceId: uuidSchema,
            expectedRevision: { type: 'integer', minimum: 0 },
            state: { type: 'string', enum: ['present', 'absent', 'excused'] },
            reason: reasonSchema,
            idempotencyKey: idempotencyKeySchema,
          },
        },
        response: {
          200: recordSchemaOf({ attendanceId: uuidSchema }),
          ...errors,
        },
      },
    },
    async (request) =>
      service.recordAttendance(
        bearerCredential(request.headers.authorization),
        request.params,
        request.body,
      ),
  );
  app.post(
    '/api/v1/classes/:classId/study-group-participation-policies',
    {
      schema: {
        ...shared,
        operationId: 'publishStudyGroupParticipationPolicy',
        params: recordSchemaOf({ classId: uuidSchema }),
        body: recordSchemaOf({
          policyVersion: {
            type: 'string',
            minLength: 1,
            maxLength: 120,
            pattern: '\\S',
          },
          policyText: { type: 'string', minLength: 25, maxLength: 10_000 },
          idempotencyKey: idempotencyKeySchema,
        }),
        response: { 200: recordSchemaOf({ policyId: uuidSchema }), ...errors },
      },
    },
    async (request) =>
      service.publishPolicy(
        bearerCredential(request.headers.authorization),
        request.params.classId,
        request.body,
      ),
  );
  app.get(
    '/api/v1/classes/:classId/study-group-participation-policies',
    {
      schema: {
        ...shared,
        operationId: 'listStudyGroupParticipationPolicies',
        params: recordSchemaOf({ classId: uuidSchema }),
        response: {
          200: recordSchemaOf({
            items: { type: 'array', items: policyProjection },
          }),
          ...errors,
        },
      },
    },
    async (request) =>
      service.policies(
        bearerCredential(request.headers.authorization),
        request.params.classId,
      ),
  );
  app.get(
    '/api/v1/classes/:classId/study-group-consent-history',
    {
      schema: {
        ...shared,
        operationId: 'listStudyGroupConsentHistory',
        params: recordSchemaOf({ classId: uuidSchema }),
        querystring: recordSchemaOf({ dependentId: uuidSchema }),
        response: {
          200: recordSchemaOf({
            items: { type: 'array', items: historyProjection },
          }),
          ...errors,
        },
      },
    },
    async (request) =>
      service.consentHistory(
        bearerCredential(request.headers.authorization),
        request.params.classId,
        request.query.dependentId,
      ),
  );
  app.post(
    `${prefix}/consent-policy`,
    {
      schema: {
        ...shared,
        operationId: 'bindStudyGroupConsentPolicy',
        params: groupParams,
        body: recordSchemaOf({
          consentScopeId: uuidSchema,
          idempotencyKey: idempotencyKeySchema,
        }),
        response: { 200: recordSchemaOf({ groupId: uuidSchema }), ...errors },
      },
    },
    async (request) =>
      service.bindPolicy(
        bearerCredential(request.headers.authorization),
        request.params,
        request.body,
      ),
  );
  app.post(
    `${prefix}/guardian-consent`,
    {
      schema: {
        ...shared,
        operationId: 'recordStudyGroupGuardianConsent',
        params: groupParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'enrollmentId',
            'policyVersion',
            'decision',
            'idempotencyKey',
          ],
          properties: {
            enrollmentId: uuidSchema,
            expectedHead: uuidSchema,
            policyVersion: { type: 'string', minLength: 1, maxLength: 256 },
            policyDigest: {
              type: 'string',
              pattern: '^[a-f0-9]{64}$',
              description:
                'The policyDigest of the text the guardian read. Required to grant permission.',
            },
            decision: { type: 'string', enum: ['granted', 'revoked'] },
            idempotencyKey: idempotencyKeySchema,
          },
        },
        response: { 200: recordSchemaOf({ consentId: uuidSchema }), ...errors },
      },
    },
    async (request) =>
      service.consent(
        bearerCredential(request.headers.authorization),
        request.params,
        request.body,
      ),
  );
}
