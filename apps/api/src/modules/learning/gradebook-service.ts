import {
  requireTeacherWorkspace,
  withAttributedPrincipal,
  withOrganizationLevelPrincipal,
  withSessionPrincipal,
  withSessionSql,
  type Principal,
} from '../../foundation/context.js';
import type { Database, Sql } from '../../foundation/database.js';
import {
  gradingSettingsOf,
  type GradingSettings,
} from '../../foundation/grading-settings.js';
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
import { recordRubricScores, type RubricScore } from './rubric-scores.js';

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
  breakdown: {
    method: 'total_points' | 'weighted_categories';
    categories: {
      key: string;
      name: string;
      weight: number | null;
      earnedPoints: number;
      possiblePoints: number;
      percentage: number | null;
      dropped: string[];
    }[];
    uncategorized: string[];
  } | null;
}

interface LearnerRow {
  class_enrollment_id: string;
  learner_person_id: string;
  given_name: string;
  family_name: string;
}

interface RubricScoreRow {
  criterionId: string;
  points: number;
  feedback: string | null;
}

interface RubricRow {
  item_id: string;
  assignment_id: string | null;
  title: string;
  criteria: {
    id: string;
    title: string;
    description: string | null;
    points: number;
  }[];
}

function withPointsText<T extends { points: number }>(row: T) {
  return { ...row, points: String(row.points) };
}

function rubricView(row: RubricRow) {
  return {
    itemId: row.item_id,
    assignmentId: row.assignment_id,
    title: row.title,
    criteria: row.criteria.map(withPointsText),
  };
}

function nullableNumeric(value: string | null) {
  return value === null ? null : numericText(value);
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
    breakdown: row.breakdown && {
      ...row.breakdown,
      categories: row.breakdown.categories.map((category) => ({
        ...category,
        earnedPoints: String(category.earnedPoints),
        possiblePoints: String(category.possiblePoints),
        percentage:
          category.percentage === null ? null : String(category.percentage),
      })),
    },
  };
}

interface RecordedResult {
  itemId: string;
  classEnrollmentId: string;
  disposition: Disposition;
  points?: string;
  feedback?: string;
  reason?: string;
  release?: boolean;
  expectedHead: number;
}

/** Records the results in one statement, so either all are kept or none. An
 * assessment is addressed by its administration; its item and evaluation ids
 * match the ones adopting a result uses, so a later adoption finds them. */
async function recordResults(
  sql: Sql,
  principal: Principal,
  classId: string,
  idempotencyKey: string,
  results: readonly RecordedResult[],
) {
  const rows = results
    .map((result) => ({
      item: result.itemId,
      new_item: deterministicId(['assessment-gradebook-item', result.itemId]),
      enrollment: result.classEnrollmentId,
      evaluation: deterministicId([
        'assessment-evaluation',
        result.itemId,
        result.classEnrollmentId,
      ]),
      revision: deterministicId([
        'gradebook-result',
        principal.actorPersonId,
        result.itemId,
        result.classEnrollmentId,
        idempotencyKey,
      ]),
      expected_head: result.expectedHead,
      disposition: result.disposition,
      points: result.points ?? null,
      feedback: result.feedback ?? null,
      reason: result.reason ?? null,
      release: result.release ?? false,
    }))
    // One order for everyone, so two teachers saving at once cannot deadlock.
    .sort((a, b) =>
      `${a.item}${a.enrollment}` < `${b.item}${b.enrollment}` ? -1 : 1,
    );
  const recorded = await sql.query<{ id: string }>(
    `SELECT becomuna_auth.record_gradebook_result(
       $1, $2, $3, r.item, r.enrollment, r.new_item, r.evaluation, r.revision,
       r.expected_head, r.disposition, r.points, r.feedback, r.reason, r.release) AS id
     FROM jsonb_to_recordset($4::jsonb) AS r(
       item uuid, new_item uuid, enrollment uuid, evaluation uuid, revision uuid,
       expected_head integer, disposition text, points numeric, feedback text,
       reason text, release boolean)`,
    [principal.sessionId, principal.digest, classId, JSON.stringify(rows)],
  );
  rows.forEach((row, index) =>
    requireMutationReceipt(recorded.rows[index]?.id, row.revision),
  );
  return rows.map((row) => row.revision);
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
          grade_category: string | null;
          source: 'assignment' | 'assessment' | 'manual';
          max_points: string | null;
          counts_at: Date | null;
          learners: number;
          recorded: number;
          extra_credit: boolean;
        }>(
          `SELECT item_id, title, category, source, max_points::text, counts_at,
                  learners, recorded, grade_category, extra_credit
           FROM becomuna_auth.staff_gradebook_items($1, $2, $3)`,
          [classId, fetchLimit, after],
        );
        const page = pageOf(rows.rows, limit, (row) => row.item_id);
        return {
          items: page.items.map((row) => ({
            id: row.item_id,
            title: row.title,
            category: row.category,
            gradeCategory: row.grade_category,
            source: row.source,
            maxPoints: nullableNumeric(row.max_points),
            countsAt: instant(row.counts_at),
            learnerCount: row.learners,
            recordedCount: row.recorded,
            extraCredit: row.extra_credit,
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
        gradeCategory?: string;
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
            body.gradeCategory ?? body.category,
            body.maxPoints,
            body.countsAt,
          ],
        );
        requireMutationReceipt(result.rows[0]?.id, itemId);
        return { itemId };
      });
    },

    setItemCategory(
      credential: string,
      classId: string,
      itemId: string,
      category: string,
    ) {
      return teacherCommand(credential, classId, async (sql, principal) => {
        const result = await sql.query<{ category: string }>(
          'SELECT becomuna_auth.set_gradebook_item_category($1, $2, $3, $4, $5, $6) AS category',
          [
            principal.sessionId,
            principal.digest,
            classId,
            itemId,
            deterministicId(['assessment-gradebook-item', itemId]),
            category,
          ],
        );
        return { category: requireVisibleResult(result.rows).category };
      });
    },

    setItemExtraCredit(
      credential: string,
      classId: string,
      itemId: string,
      extraCredit: boolean,
    ) {
      return teacherCommand(credential, classId, async (sql, principal) => {
        const result = await sql.query<{ extra_credit: boolean }>(
          'SELECT becomuna_auth.set_gradebook_item_extra_credit($1, $2, $3, $4, $5, $6) AS extra_credit',
          [
            principal.sessionId,
            principal.digest,
            classId,
            itemId,
            deterministicId(['assessment-gradebook-item', itemId]),
            extraCredit,
          ],
        );
        return { extraCredit: requireVisibleResult(result.rows).extra_credit };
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

    classRubrics(credential: string, classId: string, query: PageQuery) {
      const { limit, fetchLimit, after } = pageInput(query);
      return asTeacher(credential, classId, async (sql) => {
        const rows = await sql.query<RubricRow & { version_id: string }>(
          `SELECT item_id, assignment_id, title, version_id, criteria
           FROM becomuna_auth.staff_class_rubrics($1, $2, $3)`,
          [classId, fetchLimit, after],
        );
        const page = pageOf(rows.rows, limit, (row) => row.item_id);
        return {
          items: page.items.map((row) => ({
            ...rubricView(row),
            versionId: row.version_id,
          })),
          nextCursor: page.nextCursor,
        };
      });
    },

    setItemRubric(
      credential: string,
      classId: string,
      itemId: string,
      body: {
        criteria: { title: string; description?: string; points: string }[];
        idempotencyKey: string;
      },
    ) {
      return teacherCommand(credential, classId, async (sql, principal) => {
        const result = await sql.query<{ version_id: string | null }>(
          `SELECT becomuna_auth.set_gradebook_item_rubric(
             $1, $2, $3, $4, $5, $6::jsonb) AS version_id`,
          [
            principal.sessionId,
            principal.digest,
            classId,
            itemId,
            deterministicId([
              'gradebook-rubric',
              principal.actorPersonId,
              itemId,
              body.idempotencyKey,
            ]),
            JSON.stringify(body.criteria),
          ],
        );
        return { versionId: requireVisibleResult(result.rows).version_id };
      });
    },

    itemRubricScores(
      credential: string,
      classId: string,
      itemId: string,
      query: PageQuery,
    ) {
      const { limit, fetchLimit, after } = pageInput(query);
      return asTeacher(credential, classId, async (sql) => {
        const rows = await sql.query<{
          class_enrollment_id: string;
          learner_person_id: string;
          revision_id: string;
          scores: RubricScoreRow[];
        }>(
          `SELECT class_enrollment_id, learner_person_id, revision_id, scores
           FROM becomuna_auth.staff_item_rubric_scores($1, $2, $3, $4)`,
          [classId, itemId, fetchLimit, after],
        );
        const page = pageOf(rows.rows, limit, (row) => row.class_enrollment_id);
        return {
          items: page.items.map((row) => ({
            classEnrollmentId: row.class_enrollment_id,
            learnerPersonId: row.learner_person_id,
            revisionId: row.revision_id,
            scores: row.scores.map(withPointsText),
          })),
          nextCursor: page.nextCursor,
        };
      });
    },

    learnerRubrics(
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
        const rows = await sql.query<
          RubricRow & { scores: RubricScoreRow[] | null }
        >(
          `SELECT item_id, assignment_id, title, criteria, scores
           FROM becomuna_auth.learner_class_rubrics($1, $2, $3, $4)`,
          [learnerId, classId, fetchLimit, after],
        );
        const page = pageOf(rows.rows, limit, (row) => row.item_id);
        return {
          items: page.items.map((row) => ({
            ...rubricView(row),
            scores: row.scores?.map(withPointsText) ?? null,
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
        rubricScores?: RubricScore[];
        expectedHead: number;
        idempotencyKey: string;
      },
    ) {
      return teacherCommand(credential, classId, async (sql, principal) => {
        const { idempotencyKey, rubricScores, ...result } = body;
        const [revisionId = ''] = await recordResults(
          sql,
          principal,
          classId,
          idempotencyKey,
          [{ ...result, itemId }],
        );
        if (rubricScores)
          await recordRubricScores(sql, principal, revisionId, rubricScores);
        return {
          revisionId,
          disposition: body.disposition,
          expectedHead: body.expectedHead + 1,
        };
      });
    },

    recordScores(
      credential: string,
      classId: string,
      body: {
        scores: {
          itemId: string;
          classEnrollmentId: string;
          points: string;
          expectedHead: number;
        }[];
        reason?: string;
        release?: boolean;
        idempotencyKey: string;
      },
    ) {
      return teacherCommand(credential, classId, async (sql, principal) => {
        const recorded = await recordResults(
          sql,
          principal,
          classId,
          body.idempotencyKey,
          body.scores.map((score) => ({
            ...score,
            disposition: 'scored' as const,
            ...(body.reason && score.expectedHead > 0
              ? { reason: body.reason }
              : {}),
            release: body.release ?? false,
          })),
        );
        return { recordedCount: recorded.length };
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
                  waiting_count, final_label, breakdown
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
                  excused_count, final_label, final_percentage::text, finalized_at,
                  breakdown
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

    /**
     * Work behind the missing count that has no recorded result. The API may be
     * released before the migration that lists it; until then nothing is listed.
     */
    learnerMissingWork(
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
        const installed = await sql.query<{ available: boolean }>(
          "SELECT to_regprocedure('becomuna_auth.learner_unrecorded_missing_work(uuid,uuid,integer,uuid)') IS NOT NULL AS available",
        );
        if (!installed.rows[0]?.available)
          return { items: [], nextCursor: null };
        const rows = await sql.query<{
          work_id: string;
          kind: string;
          title: string;
          due_at: Date | null;
          max_points: string | null;
          counts_as: string;
          counts_percent: string | null;
        }>(
          `SELECT work_id, kind, title, due_at, max_points::text, counts_as,
                  counts_percent::text
           FROM becomuna_auth.learner_unrecorded_missing_work($1, $2, $3, $4)`,
          [learnerId, classId, fetchLimit, after],
        );
        const page = pageOf(rows.rows, limit, (row) => row.work_id);
        return {
          items: page.items.map((row) => ({
            id: row.work_id,
            kind: row.kind,
            title: row.title,
            dueAt: instant(row.due_at),
            maxPoints: nullableNumeric(row.max_points),
            countsAs: row.counts_as,
            countsPercent: nullableNumeric(row.counts_percent),
          })),
          nextCursor: page.nextCursor,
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
          settings: row.settings ? gradingSettingsOf(row.settings) : null,
          finalized: row.finalized,
          institutionManaged: row.institution_managed,
          defaultSettings: gradingSettingsOf(row.default_settings),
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
        recordMissing?: { active: boolean; afterHours: number };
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
        if (body.recordMissing)
          await sql.query(
            'SELECT becomuna_auth.set_missing_work_rule($1, $2, $3, $4, $5)',
            [
              principal.sessionId,
              principal.digest,
              classId,
              body.recordMissing.active,
              body.recordMissing.afterHours,
            ],
          );
        return { checkpointId: requireVisibleResult(result.rows).id };
      });
    },

    defaults(
      credential: string,
      organizationId: string,
      programId: string | null,
    ) {
      return withOrganizationLevelPrincipal(
        database,
        credential,
        organizationId,
        true,
        async (sql) => {
          const rows = await sql.query<{
            revision: number;
            settings: Record<string, unknown>;
            locked: boolean;
            source: 'organization' | 'program';
            organization_locked: boolean;
          }>('SELECT * FROM becomuna_auth.gradebook_defaults($1, $2)', [
            organizationId,
            programId,
          ]);
          const row = requireVisibleResult(rows.rows);
          return {
            revision: row.revision,
            settings: gradingSettingsOf(row.settings),
            locked: row.locked,
            source: row.source,
            organizationLocked: row.organization_locked,
          };
        },
      );
    },

    /** Without settings a program follows its organization again. */
    setDefaults(
      credential: string,
      organizationId: string,
      programId: string | null,
      body: {
        settings?: GradingSettings;
        locked: boolean;
        expectedRevision: number;
        idempotencyKey: string;
      },
    ) {
      return withOrganizationLevelPrincipal(
        database,
        credential,
        organizationId,
        false,
        async (sql, principal) => {
          const result = await sql.query<{ revision: number }>(
            `SELECT becomuna_auth.set_gradebook_defaults($1, $2, $3, $4, $5, $6, $7::jsonb, $8) AS revision`,
            [
              principal.sessionId,
              principal.digest,
              organizationId,
              programId,
              deterministicId([
                'gradebook-defaults',
                organizationId,
                programId ?? '',
                body.idempotencyKey,
              ]),
              body.expectedRevision,
              body.settings ? JSON.stringify(body.settings) : null,
              body.locked,
            ],
          );
          return { revision: requireVisibleResult(result.rows).revision };
        },
      );
    },
  };
}
