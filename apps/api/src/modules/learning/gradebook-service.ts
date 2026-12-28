import {
  requireTeacherWorkspace,
  withAttributedPrincipal,
  withManageOrganizationCommand,
  withSessionPrincipal,
  withSessionSql,
  type Principal,
} from '../../foundation/context.js';
import type { Database, Sql } from '../../foundation/database.js';
import {
  requireMutationReceipt,
  requireVisibleResult,
} from '../../foundation/errors.js';
import {
  instant,
  numericText,
  pageInput,
  pageOf,
} from '../../foundation/http.js';
import { deterministicId } from '../../foundation/identity.js';

export interface GradingSettings {
  missing?: 'block' | 'zero' | 'percent' | 'exclude';
  missingPercent?: number;
  missingGraceDays?: number;
  ungraded?: 'block' | 'exclude';
  undated?: 'block' | 'exclude';
}

export interface GradeBand {
  label: string;
  minPercent: number;
}

type ItemCategory = 'offline_work' | 'participation' | 'presentation' | 'other';
type Disposition =
  'scored' | 'missing' | 'excused' | 'ungraded' | 'feedback_only';

interface PageQuery {
  limit?: number;
  cursor?: string;
}

interface CurrentGradeRow {
  class_enrollment_id: string;
  earned_points: string;
  possible_points: string;
  percentage: string | null;
  label: string | null;
  scored_count: number;
  missing_count: number;
  excused_count: number;
}

interface LearnerRow {
  class_enrollment_id: string;
  learner_person_id: string;
  given_name: string;
  family_name: string;
}

function nullableNumeric(value: string | null) {
  return value === null ? null : numericText(value);
}

/** The settings a person can see and choose; the calculation method is fixed. */
function settingsView(settings: Record<string, unknown>) {
  const percent = settings['missingPercent'];
  return {
    missing: settings['missing'] as NonNullable<GradingSettings['missing']>,
    missingPercent: typeof percent === 'number' ? percent : null,
    missingGraceDays: Number(settings['missingGraceDays']),
    ungraded: settings['ungraded'] as NonNullable<GradingSettings['ungraded']>,
    undated: settings['undated'] as NonNullable<GradingSettings['undated']>,
  };
}

function currentGrade(row: CurrentGradeRow) {
  return {
    classEnrollmentId: row.class_enrollment_id,
    earnedPoints: numericText(row.earned_points),
    possiblePoints: numericText(row.possible_points),
    percentage: nullableNumeric(row.percentage),
    label: row.label,
    scoredCount: row.scored_count,
    missingCount: row.missing_count,
    excusedCount: row.excused_count,
  };
}

export function createGradebookService(database: Database) {
  function asTeacher<T>(
    credential: string,
    classId: string,
    work: (sql: Sql, principal: Principal) => Promise<T>,
  ) {
    return withSessionPrincipal(
      database,
      credential,
      true,
      async (sql, principal) => {
        await requireTeacherWorkspace(sql, principal, classId);
        return work(sql, principal);
      },
    );
  }

  function teacherCommand<T>(
    credential: string,
    classId: string,
    work: (sql: Sql, principal: Principal) => Promise<T>,
  ) {
    return withAttributedPrincipal(
      database,
      credential,
      false,
      async (sql, principal) => {
        await requireTeacherWorkspace(sql, principal, classId);
        return work(sql, principal);
      },
    );
  }

  return {
    items(credential: string, classId: string, query: PageQuery) {
      const { limit, fetchLimit, after } = pageInput(query);
      return asTeacher(credential, classId, async (sql) => {
        const rows = await sql.query<{
          item_id: string;
          title: string;
          category: string;
          source: 'assignment' | 'assessment' | 'manual';
          max_points: string | null;
          counts_at: Date | null;
          learners: number;
          recorded: number;
        }>(
          `SELECT item_id, title, category, source, max_points::text, counts_at,
                  learners, recorded
           FROM becomuna_auth.staff_gradebook_items($1, $2, $3)`,
          [classId, fetchLimit, after],
        );
        const page = pageOf(rows.rows, limit, (row) => row.item_id);
        return {
          items: page.items.map((row) => ({
            id: row.item_id,
            title: row.title,
            category: row.category,
            source: row.source,
            maxPoints: nullableNumeric(row.max_points),
            countsAt: instant(row.counts_at),
            learnerCount: row.learners,
            recordedCount: row.recorded,
          })),
          nextCursor: page.nextCursor,
        };
      });
    },

    createItem(
      credential: string,
      classId: string,
      body: {
        title: string;
        category: ItemCategory;
        maxPoints: string;
        countsAt: string;
        idempotencyKey: string;
      },
    ) {
      return teacherCommand(credential, classId, async (sql, principal) => {
        const itemId = deterministicId([
          'manual-gradebook-item',
          principal.actorPersonId,
          classId,
          body.idempotencyKey,
        ]);
        const result = await sql.query<{ id: string }>(
          `SELECT becomuna_auth.create_gradebook_item($1, $2, $3, $4, $5, $6, $7, $8) AS id`,
          [
            principal.sessionId,
            principal.digest,
            classId,
            itemId,
            body.title,
            body.category,
            body.maxPoints,
            body.countsAt,
          ],
        );
        requireMutationReceipt(result.rows[0]?.id, itemId);
        return { itemId };
      });
    },

    itemResults(
      credential: string,
      classId: string,
      itemId: string,
      query: PageQuery,
    ) {
      const { limit, fetchLimit, after } = pageInput(query);
      return asTeacher(credential, classId, async (sql) => {
        const rows = await sql.query<
          LearnerRow & {
            submitted: boolean;
            revision_id: string | null;
            expected_head: number;
            disposition: Disposition | null;
            points: string | null;
            feedback: string | null;
            released_at: Date | null;
          }
        >(
          `SELECT class_enrollment_id, learner_person_id, given_name, family_name,
                  submitted, revision_id, expected_head, disposition,
                  points::text, feedback, released_at
           FROM becomuna_auth.staff_gradebook_item_results($1, $2, $3, $4)`,
          [classId, itemId, fetchLimit, after],
        );
        const page = pageOf(rows.rows, limit, (row) => row.class_enrollment_id);
        return {
          items: page.items.map((row) => ({
            classEnrollmentId: row.class_enrollment_id,
            learnerPersonId: row.learner_person_id,
            givenName: row.given_name,
            familyName: row.family_name,
            submitted: row.submitted,
            revisionId: row.revision_id,
            expectedHead: row.expected_head,
            disposition: row.disposition,
            points: nullableNumeric(row.points),
            feedback: row.feedback,
            releasedAt: instant(row.released_at),
          })),
          nextCursor: page.nextCursor,
        };
      });
    },

    recordResult(
      credential: string,
      classId: string,
      itemId: string,
      body: {
        classEnrollmentId: string;
        disposition: Disposition;
        points?: string;
        feedback?: string;
        reason?: string;
        release?: boolean;
        expectedHead: number;
        idempotencyKey: string;
      },
    ) {
      return teacherCommand(credential, classId, async (sql, principal) => {
        const revisionId = deterministicId([
          'gradebook-result',
          principal.actorPersonId,
          itemId,
          body.classEnrollmentId,
          body.idempotencyKey,
        ]);
        const result = await sql.query<{ id: string }>(
          `SELECT becomuna_auth.record_gradebook_result(
             $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) AS id`,
          [
            principal.sessionId,
            principal.digest,
            classId,
            itemId,
            body.classEnrollmentId,
            deterministicId([
              'gradebook-evaluation',
              itemId,
              body.classEnrollmentId,
            ]),
            revisionId,
            body.expectedHead,
            body.disposition,
            body.points ?? null,
            body.feedback ?? null,
            body.reason ?? null,
            body.release ?? false,
          ],
        );
        requireMutationReceipt(result.rows[0]?.id, revisionId);
        return {
          revisionId,
          disposition: body.disposition,
          expectedHead: body.expectedHead + 1,
        };
      });
    },

    currentGrades(credential: string, classId: string, query: PageQuery) {
      const { limit, fetchLimit, after } = pageInput(query);
      return asTeacher(credential, classId, async (sql) => {
        const rows = await sql.query<
          CurrentGradeRow &
            LearnerRow & { waiting_count: number; final_label: string | null }
        >(
          `SELECT class_enrollment_id, learner_person_id, given_name, family_name,
                  earned_points::text, possible_points::text, percentage::text,
                  label, scored_count, missing_count, excused_count,
                  waiting_count, final_label
           FROM becomuna_auth.staff_class_current_grades($1, $2, $3)`,
          [classId, fetchLimit, after],
        );
        const page = pageOf(rows.rows, limit, (row) => row.class_enrollment_id);
        return {
          items: page.items.map((row) => ({
            ...currentGrade(row),
            learnerPersonId: row.learner_person_id,
            givenName: row.given_name,
            familyName: row.family_name,
            waitingCount: row.waiting_count,
            finalLabel: row.final_label,
          })),
          nextCursor: page.nextCursor,
        };
      });
    },

    learnerCurrentGrade(
      credential: string,
      learnerId: string,
      classId: string,
    ) {
      return withSessionSql(database, credential, true, async (sql) => {
        const rows = await sql.query<
          CurrentGradeRow & {
            final_label: string | null;
            final_percentage: string | null;
            finalized_at: Date | null;
          }
        >(
          `SELECT class_enrollment_id, earned_points::text, possible_points::text,
                  percentage::text, label, scored_count, missing_count,
                  excused_count, final_label, final_percentage::text, finalized_at
           FROM becomuna_auth.learner_class_current_grade($1, $2)`,
          [learnerId, classId],
        );
        const row = requireVisibleResult(rows.rows);
        return {
          ...currentGrade(row),
          finalLabel: row.final_label,
          finalPercentage: nullableNumeric(row.final_percentage),
          finalizedAt: instant(row.finalized_at),
        };
      });
    },

    classResult(credential: string, classId: string) {
      return asTeacher(credential, classId, async (sql) => {
        const rows = await sql.query<{
          checkpoint_id: string | null;
          title: string | null;
          valid_from: Date | null;
          valid_to: Date | null;
          bands: GradeBand[] | null;
          settings: Record<string, unknown> | null;
          finalized: boolean;
          institution_managed: boolean;
          default_settings: Record<string, unknown>;
          defaults_locked: boolean;
        }>('SELECT * FROM becomuna_auth.class_result_setup($1)', [classId]);
        const row = requireVisibleResult(rows.rows);
        return {
          checkpointId: row.checkpoint_id,
          title: row.title,
          startsAt: instant(row.valid_from),
          endsAt: instant(row.valid_to),
          bands: row.bands ?? [],
          settings: row.settings ? settingsView(row.settings) : null,
          finalized: row.finalized,
          institutionManaged: row.institution_managed,
          defaultSettings: settingsView(row.default_settings),
          defaultsLocked: row.defaults_locked,
        };
      });
    },

    configureClassResult(
      credential: string,
      classId: string,
      body: {
        title: string;
        bands: GradeBand[];
        startsAt: string;
        endsAt: string;
        settings?: GradingSettings;
        idempotencyKey: string;
      },
    ) {
      return teacherCommand(credential, classId, async (sql, principal) => {
        const id = (kind: string) =>
          deterministicId([
            'class-result',
            principal.actorPersonId,
            classId,
            body.idempotencyKey,
            kind,
          ]);
        const result = await sql.query<{ id: string }>(
          `SELECT becomuna_auth.configure_class_result(
             $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12, $13, $14::jsonb) AS id`,
          [
            principal.sessionId,
            principal.digest,
            classId,
            id('binding'),
            id('checkpoint'),
            id('policy'),
            id('policy-version'),
            id('scale'),
            id('scale-version'),
            body.title,
            JSON.stringify(body.bands),
            body.startsAt,
            body.endsAt,
            body.settings ? JSON.stringify(body.settings) : null,
          ],
        );
        return { checkpointId: requireVisibleResult(result.rows).id };
      });
    },

    defaults(credential: string, organizationId: string) {
      return withManageOrganizationCommand(
        database,
        credential,
        organizationId,
        true,
        async (sql) => {
          const rows = await sql.query<{
            revision: number;
            settings: Record<string, unknown>;
            locked: boolean;
          }>('SELECT * FROM becomuna_auth.gradebook_defaults($1)', [
            organizationId,
          ]);
          const row = requireVisibleResult(rows.rows);
          return {
            revision: row.revision,
            settings: settingsView(row.settings),
            locked: row.locked,
          };
        },
      );
    },

    setDefaults(
      credential: string,
      organizationId: string,
      body: {
        settings: GradingSettings;
        locked: boolean;
        expectedRevision: number;
        idempotencyKey: string;
      },
    ) {
      return withManageOrganizationCommand(
        database,
        credential,
        organizationId,
        false,
        async (sql, command) => {
          const result = await sql.query<{ revision: number }>(
            `SELECT becomuna_auth.set_gradebook_defaults($1, $2, $3, $4, $5, $6::jsonb, $7) AS revision`,
            [
              command.sessionId,
              command.digest,
              organizationId,
              deterministicId([
                'gradebook-defaults',
                organizationId,
                body.idempotencyKey,
              ]),
              body.expectedRevision,
              JSON.stringify(body.settings),
              body.locked,
            ],
          );
          return { revision: requireVisibleResult(result.rows).revision };
        },
      );
    },
  };
}
