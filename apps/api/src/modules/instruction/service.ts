import type { Database } from '../../foundation/database.js';
import {
  classInWorkspace,
  classScope,
  requireTeacherWorkspace,
  requireWorkspaceSelection,
  withPrincipal,
  requireCommandAttribution,
} from '../../foundation/context.js';
import { ApiError } from '../../foundation/errors.js';
import {
  decodeCursor,
  instant,
  limitOf,
  pageOf,
} from '../../foundation/http.js';
import * as repository from './repository.js';

function classItem(row: repository.ClassRow) {
  return {
    id: row.id,
    title: row.title,
    state: row.state,
    deliveryMode: row.delivery_mode,
    startsAt: instant(row.starts_at),
    endsAt: instant(row.ends_at),
  };
}

export function createInstructionService(database: Database) {
  return {
    recordAttendance(
      credential: string,
      participantId: string,
      body: { revisionId: string; expectedHead?: string | null; state: string },
    ) {
      return withPrincipal(database, credential, false, async (sql, principal) => {
        requireCommandAttribution(principal);
        const row = await repository.recordAttendance(sql, {
          sessionId: principal.sessionId,
          digest: principal.digest,
          participantId,
          revisionId: body.revisionId,
          expectedHead: body.expectedHead ?? null,
          state: body.state,
        });
        return { participantId, revisionId: row.rows[0]?.id ?? body.revisionId, state: body.state };
      });
    },
    recordPresence(
      credential: string,
      blockId: string,
      body: { enrollmentId: string; presenceId: string },
      depart: boolean,
    ) {
      return withPrincipal(database, credential, false, async (sql, principal) => {
        requireCommandAttribution(principal);
        const row = await repository.recordPresence(sql, {
          sessionId: principal.sessionId,
          digest: principal.digest,
          blockId,
          enrollmentId: body.enrollmentId,
          presenceId: body.presenceId,
          depart,
        });
        return {
          presenceId: row.rows[0]?.id ?? body.presenceId,
          blockId,
          enrollmentId: body.enrollmentId,
          state: depart ? 'departed' as const : 'present' as const,
        };
      });
    },
    teaching(credential: string, query: { limit?: number; cursor?: string }) {
      const limit = limitOf(query.limit);
      const after = query.cursor ? decodeCursor(query.cursor) : null;
      return withPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          requireWorkspaceSelection(principal);
          const visible: Array<repository.ClassRow & { operation_id: string }> =
            [];
          let cursor = after;
          for (;;) {
            const batch = await repository.teachingClasses(sql, 100, cursor);
            if (batch.rows.length === 0) {
              break;
            }
            for (const row of batch.rows) {
              const scope = await classScope(sql, row.id);
              if (scope?.as_teacher && classInWorkspace(principal, scope)) {
                visible.push(row);
              }
              if (visible.length > limit) {
                break;
              }
            }
            cursor = batch.rows[batch.rows.length - 1]?.id ?? cursor;
            if (visible.length > limit || batch.rows.length < 100) {
              break;
            }
          }
          const page = pageOf(visible, limit, (row) => row.id);
          return {
            items: page.items.map((row) => classItem(row)),
            nextCursor: page.nextCursor,
          };
        },
      );
    },
    learning(credential: string, query: { limit?: number; cursor?: string }) {
      const limit = limitOf(query.limit);
      const after = query.cursor ? decodeCursor(query.cursor) : null;
      return withPrincipal(database, credential, true, async (sql) => {
        const rows = await repository.learningClasses(sql, limit + 1, after);
        const page = pageOf(rows.rows, limit, (row) => row.enrollment_id);
        return {
          items: page.items.map((row) => classItem(row)),
          nextCursor: page.nextCursor,
        };
      });
    },
    async roster(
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
          const rows = await repository.roster(sql, classId, limit + 1, after);
          const page = pageOf(rows.rows, limit, (item) => item.id);
          return {
            items: page.items.map((item) => ({
              id: item.id,
              personId: item.person_id,
              givenName: item.given_name,
              familyName: item.family_name,
              state: item.state,
              creditMode: item.credit_mode,
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },
    schedule(credential: string, classId: string) {
      return withPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          const access = await repository.classAccess(sql, classId);
          const row = access.rows[0];
          if (!row) {
            throw new ApiError(404, 'not_found', 'The resource was not found.');
          }
          if (!row.as_learner) {
            await requireTeacherWorkspace(sql, principal, classId);
          }
          const rows = await repository.schedule(sql, classId);
          return {
            items: rows.rows.map((item) => ({
              id: item.id,
              state: item.state,
              deliveryMode: item.delivery_mode,
              title: item.event_title,
              startsAt: instant(item.scheduled_start),
              endsAt: instant(item.scheduled_end),
            })),
            nextCursor: null,
          };
        },
      );
    },
  };
}
