import { withAttributedPrincipal as withActor } from '../../foundation/context.js';
import type { Database } from '../../foundation/database.js';
import type { ExitReason } from '../../foundation/exit-reasons.js';
import { deterministicId } from '../../foundation/identity.js';
import { governedCalls } from './governed-calls.js';

export const letterCounts = ['missed', 'unexcused'] as const;
export const letterMethods = ['mail', 'email', 'in_person'] as const;

type Page = { operationId: string; limit: number; offset: number };
interface Student {
  enrollmentId: string;
  learnerId: string;
  givenName: string;
  familyName: string;
}

/** Attendance letters, and the codes a school reports for who left. */
export function createSchoolLettersService(database: Database) {
  const { read, create, change } = governedCalls(database);
  const rows = <T extends object>(
    credential: string,
    query: string,
    values: unknown[],
  ) =>
    withActor(
      database,
      credential,
      true,
      async (sql) => (await sql.query<T>(query, values)).rows,
    );
  return {
    levels: async (credential: string, operationId: string) => ({
      items: await rows<{
        levelId: string;
        name: string;
        counts: (typeof letterCounts)[number];
        days: number;
        body: string;
      }>(
        credential,
        `SELECT id AS "levelId", name, counts, days, body
           FROM becomuna_auth.attendance_letter_levels($1)`,
        [operationId],
      ),
    }),
    async createLevel(
      credential: string,
      body: {
        operationId: string;
        name: string;
        counts: string;
        days: number;
        body: string;
        idempotencyKey: string;
      },
    ) {
      return {
        levelId: await create(
          credential,
          'attendance-letter-level',
          body.operationId,
          body.idempotencyKey,
          'create_attendance_letter_level($1,$2,$3,$4,$5,$6,$7,$8)',
          (id) => [
            id,
            body.operationId,
            body.name,
            body.counts,
            body.days,
            body.body,
          ],
        ),
      };
    },
    async retireLevel(credential: string, levelId: string) {
      await change(
        credential,
        'retire_attendance_letter_level($1,$2,$3)',
        levelId,
        [levelId],
      );
      return { levelId };
    },
    due: (credential: string, query: Page) =>
      read<{
        total: number;
        items: (Student & {
          gradeLevel: string | null;
          levelId: string;
          levelName: string;
          missedDays: number;
          excusedDays: number;
        })[];
      }>(credential, 'attendance_letters_due($1,$2,$3)', [
        query.operationId,
        query.limit,
        query.offset,
      ]),
    send: (
      credential: string,
      body: {
        operationId: string;
        letters: { enrollmentId: string; levelId: string }[];
        idempotencyKey: string;
      },
    ) =>
      withActor(database, credential, false, async (sql, principal) => {
        const ids = body.letters.map((letter) =>
          deterministicId([
            'attendance-letter',
            principal.actorPersonId,
            letter.enrollmentId.toLowerCase(),
            letter.levelId.toLowerCase(),
            body.idempotencyKey,
          ]),
        );
        const { rows: sent } = await sql.query<{
          letterId: string;
          enrollmentId: string;
          guardiansTold: number;
        }>(
          `SELECT letter_id AS "letterId", enrollment_id AS "enrollmentId",
                  guardians_told AS "guardiansTold"
             FROM becomuna_auth.send_attendance_letters($1,$2,$3,$4,$5,$6)`,
          [
            principal.sessionId,
            principal.digest,
            body.operationId,
            ids,
            body.letters.map((letter) => letter.enrollmentId),
            body.letters.map((letter) => letter.levelId),
          ],
        );
        return { items: sent };
      }),
    letters: (
      credential: string,
      query: Page & { view: 'all' | 'not_sent'; search?: string },
    ) =>
      read<{
        total: number;
        notSent: number;
        items: (Student & {
          letterId: string;
          levelName: string;
          letterDate: string;
          missedDays: number;
          excusedDays: number;
          body: string;
          deliveries: {
            deliveryId: string;
            method: 'account' | (typeof letterMethods)[number];
            recipientName: string;
            sentOn: string;
          }[];
        })[];
      }>(credential, 'attendance_letters($1,$2,$3,$4,$5)', [
        query.operationId,
        query.view,
        query.search ?? null,
        query.limit,
        query.offset,
      ]),
    async recordDelivery(
      credential: string,
      letterId: string,
      body: {
        method: string;
        recipientName: string;
        sentOn: string;
        idempotencyKey: string;
      },
    ) {
      return {
        deliveryId: await create(
          credential,
          'attendance-letter-delivery',
          letterId,
          body.idempotencyKey,
          'record_attendance_letter_delivery($1,$2,$3,$4,$5,$6,$7)',
          (id) => [id, letterId, body.method, body.recipientName, body.sentOn],
        ),
      };
    },
    async removeLetter(credential: string, letterId: string, reason: string) {
      await change(
        credential,
        'remove_attendance_letter($1,$2,$3,$4)',
        letterId,
        [letterId, reason],
      );
      return { letterId };
    },
    mine: (credential: string, learnerId: string) =>
      withActor(database, credential, true, async (sql, principal) => {
        const { rows: found } = await sql.query<{
          items: {
            letterId: string;
            schoolName: string;
            title: string;
            letterDate: string;
            body: string;
          }[];
        }>('SELECT becomuna_auth.my_attendance_letters($1,$2,$3) AS items', [
          principal.sessionId,
          principal.digest,
          learnerId,
        ]);
        return { items: found[0]!.items };
      }),
    codes: async (credential: string, operationId: string) => ({
      items: await rows<{
        codeId: string;
        code: string;
        name: string;
        standardReason: ExitReason;
      }>(
        credential,
        `SELECT id AS "codeId", code, name, standard_reason AS "standardReason"
           FROM becomuna_auth.exit_codes($1)`,
        [operationId],
      ),
    }),
    async createCode(
      credential: string,
      body: {
        operationId: string;
        code: string;
        name: string;
        standardReason: ExitReason;
        idempotencyKey: string;
      },
    ) {
      return {
        codeId: await create(
          credential,
          'exit-code',
          body.operationId,
          body.idempotencyKey,
          'create_exit_code($1,$2,$3,$4,$5,$6,$7)',
          (id) => [
            id,
            body.operationId,
            body.code,
            body.name,
            body.standardReason,
          ],
        ),
      };
    },
    async retireCode(credential: string, codeId: string) {
      await change(credential, 'retire_exit_code($1,$2,$3)', codeId, [codeId]);
      return { codeId };
    },
    exits: (
      credential: string,
      query: Page & { from: string; to: string; view: 'all' | 'needs_reason' },
    ) =>
      read<{
        total: number;
        needsReason: number;
        items: (Student & {
          gradeLevel: string | null;
          programName: string;
          leftOn: string;
          kind: 'withdrawn' | 'transferred';
          standardReason: ExitReason | null;
          code: string | null;
          codeName: string | null;
          destination: string | null;
          needsReason: boolean;
        })[];
      }>(credential, 'school_exits($1,$2,$3,$4,$5,$6)', [
        query.operationId,
        query.from,
        query.to,
        query.view,
        query.limit,
        query.offset,
      ]),
  };
}
