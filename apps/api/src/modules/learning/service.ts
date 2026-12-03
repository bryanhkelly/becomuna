import type { Database, Sql } from '../../foundation/database.js';
import {
  requireCommandAttribution,
  requireTeacherWorkspace,
  requireWorkspaceSelection,
  withPrincipal,
} from '../../foundation/context.js';
import { ApiError } from '../../foundation/errors.js';
import { deterministicId } from '../../foundation/identity.js';
import {
  decodeCursor,
  instant,
  limitOf,
  numericText,
  pageOf,
} from '../../foundation/http.js';
import * as repository from './repository.js';

const POINTS = /^(?:0|[1-9]\d{0,11})(?:\.\d{1,6})?$/;

function instructionsText(value: unknown): string {
  if (typeof value === 'string') {
    return value;
  }
  return JSON.stringify(value);
}

// Each backing projection is capped at 100 rows. Search every authorized page,
// keeping its own stable cursor rather than treating the first page as exhaustive.
export async function findRecipient(sql: Sql, assignmentId: string) {
  let classAfter: string | null = null;
  do {
    const classes = await repository.learningClasses(sql, classAfter);
    for (const klass of classes.rows) {
      let after: string | null = null;
      do {
        const page = await repository.assignments(sql, klass.id, 100, after);
        const match = page.rows.find(
          (row) => row.assignment_id === assignmentId,
        );
        if (match) return match;
        after = page.rows.length === 100 ? page.rows[99]!.id : null;
      } while (after);
    }
    classAfter =
      classes.rows.length === 100 ? classes.rows[99]!.cursor_id : null;
  } while (classAfter);
  return undefined;
}

export async function findTeacherSubmission(sql: Sql, submissionId: string) {
  let classAfter: string | null = null;
  do {
    const classes = await repository.teachingClasses(sql, classAfter);
    for (const klass of classes.rows) {
      let after: string | null = null;
      do {
        const page = await repository.submissions(sql, klass.id, 100, after);
        const row = page.rows.find(
          (item) => item.submission_id === submissionId,
        );
        if (row) return { row, classId: klass.id };
        after =
          page.rows.length === 100 ? page.rows[99]!.submission_id : null;
      } while (after);
    }
    classAfter =
      classes.rows.length === 100 ? classes.rows[99]!.cursor_id : null;
  } while (classAfter);
  return undefined;
}

export function createLearningService(database: Database) {
  return {
    assignments(
      credential: string,
      classId: string,
      query: { limit?: number; cursor?: string },
    ) {
      const limit = limitOf(query.limit);
      const after = query.cursor ? decodeCursor(query.cursor) : null;
      return withPrincipal(database, credential, true, async (sql) => {
        const access = await repository.classAccess(sql, classId);
        if (!access.rows[0]?.as_learner) {
          throw new ApiError(404, 'not_found', 'The resource was not found.');
        }
        const rows = await repository.assignments(
          sql,
          classId,
          limit + 1,
          after,
        );
        const page = pageOf(rows.rows, limit, (row) => row.id);
        return {
          items: page.items.map((row) => ({
            id: row.id,
            assignmentId: row.assignment_id,
            title: row.title,
            revisionId: row.revision_id,
            instructions: instructionsText(row.instructions),
            dueAt: instant(row.due_at),
          })),
          nextCursor: page.nextCursor,
        };
      });
    },

    async submit(
      credential: string,
      assignmentId: string,
      body: { response: Record<string, unknown>; idempotencyKey: string },
    ) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          const recipient = await findRecipient(sql, assignmentId);
          if (!recipient) {
            throw new ApiError(404, 'not_found', 'The resource was not found.');
          }
          const submissionId = deterministicId([
            'submission',
            principal.actorPersonId,
            recipient.id,
            body.idempotencyKey,
          ]);
          const revisionId = deterministicId([
            'submission-revision',
            principal.actorPersonId,
            recipient.id,
            body.idempotencyKey,
          ]);
          await repository.submit(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            recipientId: recipient.id,
            submissionId,
            revisionId,
            response: body.response,
          });
          return {
            submissionId,
            revisionId,
            recipientId: recipient.id,
            assignmentId,
            state: 'submitted',
          };
        },
      );
    },

    submissions(
      credential: string,
      classId: string,
      query: { limit?: number; cursor?: string },
    ) {
      const limit = limitOf(query.limit);
      const after = query.cursor ? decodeCursor(query.cursor) : null;
      return withPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          await requireTeacherWorkspace(sql, principal, classId);
          const rows = await repository.submissions(
            sql,
            classId,
            limit + 1,
            after,
          );
          const page = pageOf(rows.rows, limit, (row) => row.submission_id);
          return {
            items: page.items.map((row) => ({
              id: row.submission_id,
              revisionId: row.revision_id,
              recipientId: row.recipient_id,
              assignmentId: row.assignment_id,
              evaluationId: row.evaluation_id,
              learnerPersonId: row.learner_person_id,
              givenName: row.given_name,
              familyName: row.family_name,
              state: row.state,
              revision: row.revision,
              expectedHead: row.expected_head,
              points: row.points === null ? null : numericText(row.points),
              feedback: row.feedback,
              releasedAt: instant(row.released_at),
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },

    async grade(
      credential: string,
      submissionId: string,
      body: {
        points: string;
        feedback: string;
        reason?: string;
        expectedHead: number;
        idempotencyKey: string;
      },
    ) {
      if (!POINTS.test(body.points)) {
        throw new ApiError(
          400,
          'invalid_request',
          'The request could not be validated.',
          {
            fields: { points: ['must be a decimal string'] },
          },
        );
      }
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          requireWorkspaceSelection(principal);
          const match = await findTeacherSubmission(sql, submissionId);
          const found = match?.row;
          if (!found?.evaluation_id || !match) {
            throw new ApiError(404, 'not_found', 'The resource was not found.');
          }
          const classId = match.classId;
          await requireTeacherWorkspace(sql, principal, classId);
          const revisionId = deterministicId([
            'grade',
            principal.actorPersonId,
            submissionId,
            body.idempotencyKey,
          ]);
          await repository.grade(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            evaluationId: found.evaluation_id,
            submissionRevisionId: found.revision_id,
            revisionId,
            expectedHead: body.expectedHead,
            points: body.points,
            feedback: body.feedback,
            reason: body.reason ?? null,
          });
          const current =
            (await findTeacherSubmission(sql, submissionId))?.row ?? found;
          return {
            revisionId,
            evaluationId: found.evaluation_id,
            submissionRevisionId: found.revision_id,
            points: body.points,
            feedback: body.feedback,
            state: 'finalized',
            releasedAt: instant(current.released_at),
            expectedHead: body.expectedHead + 1,
          };
        },
      );
    },

    async release(credential: string, revisionId: string) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          await repository.release(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            revisionId,
          });
          return { revisionId, state: 'released' };
        },
      );
    },

    startStudy(
      credential: string,
      enrollmentId: string,
      body: { clientId: string; idempotencyKey: string },
    ) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          const studyId = deterministicId([
            'learner-study',
            principal.actorPersonId,
            enrollmentId,
            body.idempotencyKey,
          ]);
          const result = await repository.startStudy(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            enrollmentId,
            studyId,
            clientId: body.clientId,
          });
          const id = result.rows[0]?.id;
          if (id !== studyId) {
            throw new ApiError(
              500,
              'internal_error',
              'An unexpected error occurred.',
            );
          }
          return { studyId: id };
        },
      );
    },

    recordStudyActivity(
      credential: string,
      studyId: string,
      body: {
        activityId: string;
        eventKey: string;
        kind: string;
        occurredAt: string;
        payload: Record<string, unknown>;
      },
    ) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          const eventId = deterministicId([
            'learner-study-event',
            principal.actorPersonId,
            studyId,
            body.eventKey,
          ]);
          const result = await repository.recordStudyActivity(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            studyId,
            eventId,
            ...body,
          });
          const id = result.rows[0]?.id;
          if (id !== eventId) {
            throw new ApiError(
              500,
              'internal_error',
              'An unexpected error occurred.',
            );
          }
          return { studyId, eventId: id };
        },
      );
    },

    endStudy(credential: string, studyId: string) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          const result = await repository.endStudy(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            studyId,
          });
          if (result.rows[0]?.id !== studyId) {
            throw new ApiError(
              500,
              'internal_error',
              'An unexpected error occurred.',
            );
          }
          return { studyId, state: 'ended' as const };
        },
      );
    },

    assessmentItems(
      credential: string,
      attemptId: string,
      query: { limit?: number; cursor?: string },
    ) {
      const limit = limitOf(query.limit);
      const after = query.cursor ? decodeCursor(query.cursor) : null;
      return withPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          const rows = await repository.assessmentItems(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            attemptId,
            limit: limit + 1,
            after,
          });
          const page = pageOf(rows.rows, limit, (row) => row.item_id);
          return {
            items: page.items.map((row) => ({
              itemId: row.item_id,
              position: row.position,
              maxPoints: numericText(row.max_points),
              prompt: row.prompt,
              responseRevision: row.response_revision,
              response: row.response,
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },

    startAssessment(
      credential: string,
      administrationId: string,
      body: {
        enrollmentId: string;
        grantId?: string;
        idempotencyKey: string;
      },
    ) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          const attemptId = deterministicId([
            'fixed-assessment',
            principal.actorPersonId,
            administrationId,
            body.enrollmentId,
            body.idempotencyKey,
          ]);
          const result = await repository.startFixedAssessment(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            administrationId,
            enrollmentId: body.enrollmentId,
            attemptId,
            grantId: body.grantId ?? null,
          });
          const id = result.rows[0]?.id;
          if (!id) {
            throw new ApiError(
              500,
              'internal_error',
              'An unexpected error occurred.',
            );
          }
          return { attemptId: id };
        },
      );
    },

    saveAssessment(
      credential: string,
      attemptId: string,
      itemId: string,
      body: {
        expectedRevision: number;
        response: Record<string, unknown>;
        idempotencyKey: string;
      },
    ) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          const responseId = deterministicId([
            'assessment-response',
            principal.actorPersonId,
            attemptId,
            itemId,
            body.idempotencyKey,
          ]);
          const result = await repository.saveAssessmentResponse(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            attemptId,
            itemId,
            responseId,
            expectedRevision: body.expectedRevision,
            response: body.response,
          });
          const id = result.rows[0]?.id;
          if (!id) {
            throw new ApiError(
              500,
              'internal_error',
              'An unexpected error occurred.',
            );
          }
          return { responseId: id, attemptId, itemId };
        },
      );
    },

    submitAssessment(credential: string, attemptId: string) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          const result = await repository.submitFixedAssessment(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            attemptId,
          });
          const id = result.rows[0]?.id;
          if (!id) {
            throw new ApiError(
              500,
              'internal_error',
              'An unexpected error occurred.',
            );
          }
          return { attemptId: id, state: 'submitted' as const };
        },
      );
    },

    gradebook(
      credential: string,
      classId: string,
      query: { limit?: number; cursor?: string },
    ) {
      const limit = limitOf(query.limit);
      const after = query.cursor ? decodeCursor(query.cursor) : null;
      return withPrincipal(database, credential, true, async (sql) => {
        const access = await repository.classAccess(sql, classId);
        if (!access.rows[0]?.as_learner) {
          throw new ApiError(404, 'not_found', 'The resource was not found.');
        }
        const rows = await repository.gradebook(sql, classId, limit + 1, after);
        const page = pageOf(rows.rows, limit, (row) => row.id);
        return {
          items: page.items.map((row) => ({
            id: row.id,
            itemId: row.item_id,
            title: row.title,
            maxPoints:
              row.max_points === null ? null : numericText(row.max_points),
            revisionId: row.revision_id,
            points: row.points === null ? null : numericText(row.points),
            feedback: row.feedback,
            releasedAt: instant(row.released_at),
          })),
          nextCursor: page.nextCursor,
        };
      });
    },
  };
}
