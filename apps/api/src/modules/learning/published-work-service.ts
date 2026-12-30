import {
  withAttributedPrincipal,
  withSessionSql,
} from '../../foundation/context.js';
import type { Database } from '../../foundation/database.js';
import {
  requireMutationReceipt,
  requireVisibleResult,
} from '../../foundation/errors.js';
import { instant, pageInput, pageOf } from '../../foundation/http.js';
import { deterministicId } from '../../foundation/identity.js';
import * as repository from './repository.js';
import { createTeacherWork } from './teacher-work.js';

interface PageQuery {
  limit?: number;
  cursor?: string;
}

export type CommentAnchor =
  | { kind: 'text'; start: number; end: number; quote: string }
  | { kind: 'file'; assetId: string; page?: number };

/** Putting published work right, and comments on what learners handed in. */
export function createPublishedWorkService(database: Database) {
  const { asTeacher, teacherCommand } = createTeacherWork(database);

  return {
    correctAssignment(
      credential: string,
      classId: string,
      assignmentId: string,
      body: {
        expectedRevision: number;
        title: string;
        instructions: string;
        dueAt: string | null;
        maxPoints: string;
        forEveryone: boolean;
        idempotencyKey: string;
      },
    ) {
      return teacherCommand(credential, classId, async (sql, principal) => {
        const context = requireVisibleResult(
          (await repository.assignmentContext(sql, assignmentId)).rows.filter(
            (row) => row.class_id === classId,
          ),
        );
        const corrected = await sql.query<{ revision: number }>(
          `SELECT becomuna_auth.correct_published_assignment(
             $1, $2, $3, $4, $5, $6, $7, $8::timestamptz, $9) AS revision`,
          [
            principal.sessionId,
            principal.digest,
            context.assignment_id,
            deterministicId([
              'assignment-correction',
              principal.actorPersonId,
              assignmentId,
              body.idempotencyKey,
            ]),
            body.expectedRevision,
            body.title,
            body.instructions,
            body.dueAt,
            body.maxPoints,
          ],
        );
        await sql.query(
          'SELECT becomuna_auth.set_assignment_for_everyone($1, $2, $3, $4)',
          [
            principal.sessionId,
            principal.digest,
            assignmentId,
            body.forEveryone,
          ],
        );
        return { revision: requireVisibleResult(corrected.rows).revision };
      });
    },

    learnersWithout(
      credential: string,
      classId: string,
      assignmentId: string,
      query: PageQuery,
    ) {
      const { limit, fetchLimit, after } = pageInput(query);
      return asTeacher(credential, classId, async (sql) => {
        const rows = await sql.query<{
          class_enrollment_id: string;
          given_name: string;
          family_name: string;
        }>(
          `SELECT class_enrollment_id, given_name, family_name
           FROM becomuna_auth.staff_learners_without_assignment($1, $2, $3, $4)`,
          [classId, assignmentId, fetchLimit, after],
        );
        const page = pageOf(rows.rows, limit, (row) => row.class_enrollment_id);
        return {
          items: page.items.map((row) => ({
            classEnrollmentId: row.class_enrollment_id,
            givenName: row.given_name,
            familyName: row.family_name,
          })),
          nextCursor: page.nextCursor,
        };
      });
    },

    giveToLearner(
      credential: string,
      classId: string,
      assignmentId: string,
      body: {
        classEnrollmentId: string;
        submitBy?: string;
        note?: string;
        idempotencyKey: string;
      },
    ) {
      return teacherCommand(credential, classId, async (sql, principal) => {
        const given = await sql.query<{ id: string }>(
          `SELECT becomuna_auth.give_assignment_to_learner(
             $1, $2, $3, $4, $5, $6, $7, $8::timestamptz) AS id`,
          [
            principal.sessionId,
            principal.digest,
            classId,
            assignmentId,
            body.classEnrollmentId,
            deterministicId([
              'assignment-given',
              principal.actorPersonId,
              assignmentId,
              body.classEnrollmentId,
              body.idempotencyKey,
            ]),
            body.note?.trim() || 'This was added for you.',
            body.submitBy ?? null,
          ],
        );
        requireMutationReceipt(given.rows[0]?.id, body.classEnrollmentId);
        return { classEnrollmentId: body.classEnrollmentId };
      });
    },

    correctItem(
      credential: string,
      classId: string,
      itemId: string,
      body: {
        title: string;
        maxPoints: string;
        countsAt: string;
        expected: { title: string; maxPoints: string; countsAt: string };
      },
    ) {
      return teacherCommand(credential, classId, async (sql, principal) => {
        const corrected = await sql.query<{ id: string }>(
          `SELECT becomuna_auth.correct_gradebook_item(
             $1, $2, $3, $4, $5, $6, $7::timestamptz, $8::jsonb) AS id`,
          [
            principal.sessionId,
            principal.digest,
            classId,
            itemId,
            body.title,
            body.maxPoints,
            body.countsAt,
            JSON.stringify(body.expected),
          ],
        );
        requireMutationReceipt(corrected.rows[0]?.id, itemId);
        return { itemId };
      });
    },

    setRemoved(
      credential: string,
      classId: string,
      itemId: string,
      removed: boolean,
    ) {
      return teacherCommand(credential, classId, async (sql, principal) => {
        const result = await sql.query<{ removed: boolean }>(
          'SELECT becomuna_auth.set_graded_work_removed($1, $2, $3, $4, $5) AS removed',
          [principal.sessionId, principal.digest, classId, itemId, removed],
        );
        return { removed: requireVisibleResult(result.rows).removed };
      });
    },

    removedWork(credential: string, classId: string, query: PageQuery) {
      const { limit, fetchLimit, after } = pageInput(query);
      return asTeacher(credential, classId, async (sql) => {
        const rows = await sql.query<{
          item_id: string;
          title: string;
          source: 'assignment' | 'manual';
          recorded: number;
          removed_at: Date;
        }>(
          `SELECT item_id, title, source, recorded, removed_at
           FROM becomuna_auth.staff_removed_work($1, $2, $3)`,
          [classId, fetchLimit, after],
        );
        const page = pageOf(rows.rows, limit, (row) => row.item_id);
        return {
          items: page.items.map((row) => ({
            id: row.item_id,
            title: row.title,
            source: row.source,
            recordedCount: row.recorded,
            removedAt: instant(row.removed_at),
          })),
          nextCursor: page.nextCursor,
        };
      });
    },

    submissionComments(
      credential: string,
      classId: string,
      revisionId: string,
      query: PageQuery,
    ) {
      const { limit, fetchLimit, after } = pageInput(query);
      return asTeacher(credential, classId, async (sql) => {
        const rows = await sql.query<{
          comment_id: string;
          anchor: CommentAnchor;
          comment: string;
          author_name: string;
          own: boolean;
          created_at: Date;
          shown: boolean;
        }>(
          `SELECT comment_id, anchor, comment, author_name, own, created_at, shown
           FROM becomuna_auth.staff_submission_comments($1, $2, $3, $4)`,
          [classId, revisionId, fetchLimit, after],
        );
        const page = pageOf(rows.rows, limit, (row) => row.comment_id);
        return {
          items: page.items.map((row) => ({
            id: row.comment_id,
            anchor: row.anchor,
            comment: row.comment,
            authorName: row.author_name,
            own: row.own,
            createdAt: instant(row.created_at),
            shownToLearner: row.shown,
          })),
          nextCursor: page.nextCursor,
        };
      });
    },

    commentOnSubmission(
      credential: string,
      classId: string,
      revisionId: string,
      body: { anchor: CommentAnchor; comment: string; idempotencyKey: string },
    ) {
      return teacherCommand(credential, classId, async (sql, principal) => {
        const commentId = deterministicId([
          'submission-comment',
          principal.actorPersonId,
          revisionId,
          body.idempotencyKey,
        ]);
        const saved = await sql.query<{ id: string }>(
          `SELECT becomuna_auth.comment_on_submission(
             $1, $2, $3, $4, $5, $6::jsonb, $7) AS id`,
          [
            principal.sessionId,
            principal.digest,
            classId,
            revisionId,
            commentId,
            JSON.stringify(body.anchor),
            body.comment,
          ],
        );
        requireMutationReceipt(saved.rows[0]?.id, commentId);
        return { commentId };
      });
    },

    removeSubmissionComment(
      credential: string,
      classId: string,
      commentId: string,
    ) {
      return teacherCommand(credential, classId, async (sql, principal) => {
        const removed = await sql.query<{ id: string }>(
          'SELECT becomuna_auth.remove_submission_comment($1, $2, $3, $4) AS id',
          [principal.sessionId, principal.digest, classId, commentId],
        );
        requireMutationReceipt(removed.rows[0]?.id, commentId);
        return { commentId };
      });
    },

    learnerComments(
      credential: string,
      learnerId: string,
      classId: string,
      query: PageQuery,
    ) {
      const { limit, fetchLimit, after } = pageInput(query);
      return withSessionSql(database, credential, true, async (sql) => {
        requireVisibleResult(
          (
            await sql.query(
              'SELECT class_enrollment_id FROM becomuna_auth.learner_class_current_grade($1, $2)',
              [learnerId, classId],
            )
          ).rows,
        );
        const rows = await sql.query<{
          comment_id: string;
          assignment_id: string;
          assignment_title: string;
          submission_id: string;
          anchor: CommentAnchor;
          comment: string;
          author_name: string;
          created_at: Date;
        }>(
          `SELECT comment_id, assignment_id, assignment_title, submission_id, anchor,
                  comment, author_name, created_at
           FROM becomuna_auth.learner_submission_comments($1, $2, $3, $4)`,
          [learnerId, classId, fetchLimit, after],
        );
        const page = pageOf(rows.rows, limit, (row) => row.comment_id);
        return {
          items: page.items.map((row) => ({
            id: row.comment_id,
            assignmentId: row.assignment_id,
            assignmentTitle: row.assignment_title,
            submissionId: row.submission_id,
            anchor: row.anchor,
            comment: row.comment,
            authorName: row.author_name,
            createdAt: instant(row.created_at),
          })),
          nextCursor: page.nextCursor,
        };
      });
    },

    savedComments(credential: string) {
      return withSessionSql(database, credential, true, async (sql) => ({
        items: (
          await sql.query<{ id: string; body: string }>(
            'SELECT comment_id AS id, body FROM becomuna_auth.my_teacher_comments()',
          )
        ).rows,
      }));
    },

    saveComment(
      credential: string,
      body: { body: string; idempotencyKey: string },
    ) {
      return withAttributedPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          const saved = await sql.query<{ id: string }>(
            'SELECT becomuna_auth.save_teacher_comment($1, $2, $3, $4) AS id',
            [
              principal.sessionId,
              principal.digest,
              deterministicId([
                'saved-comment',
                principal.actorPersonId,
                body.idempotencyKey,
              ]),
              body.body,
            ],
          );
          // Saving the same words again answers with the comment already kept.
          return { id: requireVisibleResult(saved.rows).id };
        },
      );
    },

    removeSavedComment(credential: string, commentId: string) {
      return withAttributedPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          await sql.query(
            'SELECT becomuna_auth.remove_teacher_comment($1, $2, $3)',
            [principal.sessionId, principal.digest, commentId],
          );
          return { id: commentId };
        },
      );
    },
  };
}
