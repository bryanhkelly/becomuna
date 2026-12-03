import type { Database } from '../../foundation/database.js';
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
          const owned = await repository.learningClasses(sql);
          let recipient: repository.AssignmentRow | undefined;
          for (const klass of owned.rows) {
            const rows = await repository.assignments(sql, klass.id, 100, null);
            recipient = rows.rows.find(
              (row) => row.assignment_id === assignmentId,
            );
            if (recipient) {
              break;
            }
          }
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
          const teaching = await repository.teachingClasses(sql);
          let found: repository.SubmissionRow | undefined;
          let classId = '';
          for (const klass of teaching.rows) {
            const rows = await repository.submissions(sql, klass.id, 100, null);
            found = rows.rows.find((row) => row.submission_id === submissionId);
            if (found) {
              classId = klass.id;
              break;
            }
          }
          if (!found?.evaluation_id) {
            throw new ApiError(404, 'not_found', 'The resource was not found.');
          }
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
          const refreshed = await repository.submissions(
            sql,
            classId,
            100,
            null,
          );
          const current =
            refreshed.rows.find((row) => row.submission_id === submissionId) ??
            found;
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
