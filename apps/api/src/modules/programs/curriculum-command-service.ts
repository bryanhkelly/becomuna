import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Database } from '../../foundation/database.js';
import { withCommandAttributionBoundary } from '../../foundation/context.js';
import { ApiError, requireVisibleResult } from '../../foundation/errors.js';
import { deterministicId } from '../../foundation/identity.js';
import { previewCurriculumImport } from './curriculum-import-preview.js';
import {
  CurriculumPlanProblems,
  type CurriculumPlanProblem,
  describesCourse,
  reviewCurriculumPlan,
  staffAssetKeys,
  validateCurriculumPlan,
} from './curriculum-plan.js';
import {
  type CurriculumContentVerifier,
  prepareManagedCurriculumScaffold,
  verifyManagedCurriculumBatch,
} from './curriculum-managed-import.js';
import {
  hasCourseDetails,
  hasLessonDetails,
  hasLessonStaffContent,
} from './lesson-details.js';
import * as repository from './repository.js';

const digest = z.string().regex(/^[a-f0-9]{64}$/);
const request = z.strictObject({
  operationId: z.uuid(),
  uploadId: z.uuid(),
  rightsGrantId: z.uuid(),
});
const importRequest = request.extend({
  replacedAssetKeys: z.array(z.string()).max(10_000).optional(),
});
const checkRequest = z.strictObject({
  operationId: z.uuid(),
  plan: z.unknown(),
});
/** The most problems one answer lists; the total is always given. */
const listedProblems = 200;
const batchRequest = request.extend({ planImportId: z.uuid() });
const readRequest = z.strictObject({
  operationId: z.uuid(),
  importId: z.uuid(),
});
const writeReceipt = z.object({
  importId: z.uuid(),
  replayed: z.boolean(),
  releaseBlocked: z.literal(true),
  linkedCount: z.number().int().nonnegative().optional(),
});
const inventoryItem = z.strictObject({
  assetKey: z.string(),
  kind: z.string(),
  assetId: z.uuid().nullable(),
  digest: digest.nullable(),
  batchImportId: z.uuid().nullable(),
  receiptPresent: z.boolean(),
  managedActivationVerified: z.boolean(),
  rightsCurrent: z.boolean(),
  expectedPlacements: z.number().int().nonnegative(),
  linkedPlacements: z.number().int().nonnegative(),
  nativePlacementComplete: z.boolean(),
  bytesReverified: z.literal(false),
  editorialApproved: z.literal(false),
  loadable: z.boolean(),
});
const reviewRequest = readRequest.extend({
  courseVersionId: z.uuid(),
  decision: z.enum(['approved', 'rejected']),
  contentDigest: digest,
  idempotencyKey: z.string().min(1),
});
const courseRelease = z.object({
  course_version_id: z.uuid(),
  content_digest: digest,
  ready: z.boolean(),
  blockers: z.array(
    z.strictObject({
      assetKey: z.string().nullable(),
      reason: z.enum([
        'not_loaded',
        'cannot_be_loaded',
        'rights_lapsed',
        'not_placed',
        'plan_rights_lapsed',
        'no_delivery_plan',
      ]),
    }),
  ),
  review_decision: z.string().nullable(),
  review_current: z.boolean(),
  reviewed_at: z.union([z.date(), z.string()]).nullable(),
});
const nativeCourse = z.strictObject({
  key: z.string(),
  courseId: z.uuid(),
  courseVersionId: z.uuid(),
  title: z.string(),
  state: z.enum(['draft', 'published', 'retired']),
  unitCount: z.number().int().nonnegative(),
  lessonCount: z.number().int().nonnegative(),
  activityCount: z.number().int().nonnegative(),
});
const planReceipt = z.object({
  importId: z.uuid(),
  publisherId: z.uuid(),
  packageKey: z.string(),
  revision: z.number().int().positive(),
  planDigest: digest,
  plan: z.unknown(),
  sourceRightsCurrent: z.boolean(),
  createdAt: z.string(),
  courses: z.array(nativeCourse).max(200),
  inventory: z.array(inventoryItem).max(10000),
  publicationAuthorized: z.literal(false),
  releaseBlocked: z.literal(true),
});

export function parseNativeCurriculumPlan(input: unknown, importId: string) {
  const receipt = planReceipt.parse(input);
  const preview = previewCurriculumImport(receipt.plan);
  if (
    receipt.importId !== importId ||
    receipt.packageKey !== preview.packageKey ||
    receipt.revision !== preview.revision ||
    receipt.planDigest !== preview.planDigest
  ) {
    throw new Error('Native curriculum lineage mismatch');
  }
  const plan = validateCurriculumPlan(receipt.plan);
  const requirements = new Map(plan.assets.map((asset) => [asset.key, asset]));
  const seen = new Set<string>();
  for (const item of receipt.inventory) {
    const requirement = requirements.get(item.assetKey);
    if (
      !requirement ||
      requirement.kind !== item.kind ||
      seen.has(item.assetKey) ||
      item.linkedPlacements > item.expectedPlacements ||
      item.nativePlacementComplete !==
        (item.expectedPlacements > 0 &&
          item.linkedPlacements === item.expectedPlacements) ||
      (item.receiptPresent
        ? !item.assetId || !item.digest || !item.batchImportId
        : item.assetId !== null ||
          item.digest !== null ||
          item.batchImportId !== null ||
          item.managedActivationVerified ||
          item.rightsCurrent ||
          item.linkedPlacements !== 0)
    ) {
      throw new Error('Native curriculum inventory mismatch');
    }
    seen.add(item.assetKey);
  }
  if (seen.size !== requirements.size) {
    throw new Error('Native curriculum inventory incomplete');
  }
  if (
    receipt.courses.length !== plan.courses.length ||
    receipt.courses.some(
      (course, index) => course.key !== plan.courses[index]!.key,
    )
  ) {
    throw new Error('Native curriculum courses mismatch');
  }
  return { ...receipt, plan };
}

type NativeCurriculumPlan = ReturnType<typeof parseNativeCurriculumPlan>;

/** Where a plan stands against the newest import of its package. */
function checkRevision(
  proposed: number,
  planDigest: string | null,
  latest: NativeCurriculumPlan | null,
): {
  disposition: 'new' | 'revise' | 'replay';
  problems: CurriculumPlanProblem[];
} {
  const problem = (message: string) => [{ path: 'revision', message }];
  if (!latest) {
    return {
      disposition: 'new',
      problems:
        proposed === 1
          ? []
          : problem(
              'No plan with this package key is imported yet, so its revision must be 1',
            ),
    };
  }
  const { revision } = latest;
  if (proposed === revision && planDigest === latest.planDigest) {
    return { disposition: 'replay', problems: [] };
  }
  if (!latest.courses.some((course) => course.state !== 'draft')) {
    return {
      disposition: 'revise',
      problems: problem(
        `Revision ${revision} of this package is imported and none of its courses is published. Discard that import first, and keep the revision at ${revision}`,
      ),
    };
  }
  return {
    disposition: 'revise',
    problems:
      proposed === revision + 1
        ? []
        : problem(
            `Revision ${revision} of this package is already imported, so a changed plan must be revision ${revision + 1}`,
          ),
  };
}

function contentState(item: NativeCurriculumPlan['inventory'][number]) {
  if (!item.receiptPresent) return 'planned' as const;
  if (!item.rightsCurrent || !item.managedActivationVerified) {
    return 'rights_lapsed' as const;
  }
  return item.nativePlacementComplete
    ? ('loaded' as const)
    : ('placement_missing' as const);
}

/**
 * What stands between a course and release. The database decides this and
 * checks it again when the course is published.
 */
function releaseView(input: unknown, titles: ReadonlyMap<string, string>) {
  const release = courseRelease.parse(input);
  const review = !release.review_decision
    ? ('none' as const)
    : !release.review_current
      ? ('outdated' as const)
      : release.review_decision === 'approved'
        ? ('approved' as const)
        : ('rejected' as const);
  return {
    contentDigest: release.content_digest,
    ready: release.ready,
    review,
    reviewedAt: release.reviewed_at
      ? new Date(release.reviewed_at).toISOString()
      : null,
    blockers: release.blockers.map((blocker) => ({
      ...blocker,
      title: blocker.assetKey ? (titles.get(blocker.assetKey) ?? null) : null,
    })),
  };
}

/** What an author sees of an import. Loaded is not approved or published. */
export function curriculumPlanImportView(
  receipt: NativeCurriculumPlan,
  releases: readonly { course_version_id: string }[],
) {
  const { plan } = receipt;
  const titles = new Map(plan.assets.map((asset) => [asset.key, asset.title]));
  const release = new Map(releases.map((row) => [row.course_version_id, row]));
  const items = new Map(receipt.inventory.map((item) => [item.assetKey, item]));
  const lessons = new Map(plan.lessons.map((lesson) => [lesson.key, lesson]));
  const modules = new Map(plan.modules.map((module) => [module.key, module]));
  const lessonsOf = (course: (typeof plan.courses)[number]) =>
    [
      ...new Set(
        course.lessonKeys ??
          course.moduleKeys.flatMap((key) => modules.get(key)!.lessonKeys),
      ),
    ].map((key) => lessons.get(key)!);
  const forStaff = staffAssetKeys(plan);
  const loaded = (keys: readonly string[]) =>
    keys.filter((key) => contentState(items.get(key)!) === 'loaded').length;
  return {
    importId: receipt.importId,
    packageKey: receipt.packageKey,
    title: plan.title,
    revision: receipt.revision,
    planDigest: receipt.planDigest,
    createdAt: new Date(receipt.createdAt).toISOString(),
    sourceRightsCurrent: receipt.sourceRightsCurrent,
    courses: receipt.courses.map((course, index) => ({
      ...course,
      release: releaseView(release.get(course.courseVersionId), titles),
      assignmentCount: lessonsOf(plan.courses[index]!).flatMap(
        (lesson) => lesson.assignments ?? [],
      ).length,
      assessmentCount: lessonsOf(plan.courses[index]!).flatMap(
        (lesson) => lesson.assessments ?? [],
      ).length,
      deliveryPlans: plan.courses[index]!.deliveryPlans.map((delivery) => ({
        key: delivery.key,
        mode: delivery.mode,
        sessionCount: delivery.sessions.length,
        requiredCount: delivery.requiredAssetKeys.length,
        requiredLoaded: loaded(delivery.requiredAssetKeys),
        optionalCount: delivery.optionalAssetKeys.length,
        optionalLoaded: loaded(delivery.optionalAssetKeys),
      })),
    })),
    content: plan.assets.map((asset) => {
      const item = items.get(asset.key)!;
      return {
        assetKey: asset.key,
        title: asset.title,
        kind: asset.kind,
        staffOnly: forStaff.has(asset.key),
        state: contentState(item),
        loadable: item.loadable && receipt.sourceRightsCurrent,
        placementCount: item.expectedPlacements,
        linkedPlacementCount: item.linkedPlacements,
      };
    }),
  };
}

function refused(message: string, fields?: Record<string, string[]>) {
  return new ApiError(
    422,
    'invalid_precondition',
    message,
    fields ? { fields } : undefined,
  );
}

/** A stored file that is not JSON is the author's to fix; any other read failure is not. */
function manifestReader(files: CurriculumContentVerifier) {
  const guard = async <T>(work: Promise<T>): Promise<T> => {
    try {
      return await work;
    } catch (error) {
      if (error instanceof ApiError) throw error;
      if (error instanceof SyntaxError) {
        throw refused('The file is not valid JSON.');
      }
      const failure = new ApiError(
        503,
        'unavailable',
        'The stored file could not be read. Try again.',
      );
      failure.cause = error;
      throw failure;
    }
  };
  return {
    readCurriculumManifest: (
      ...input: Parameters<CurriculumContentVerifier['readCurriculumManifest']>
    ) => guard(files.readCurriculumManifest(...input)),
    verifyCurriculumContent: (
      ...input: Parameters<CurriculumContentVerifier['verifyCurriculumContent']>
    ) => guard(files.verifyCurriculumContent(...input)),
  } satisfies CurriculumContentVerifier;
}

/** Report what is wrong with an author's file rather than a server fault. */
async function checked<T>(subject: string, work: () => Promise<T>) {
  try {
    return await work();
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (error instanceof z.ZodError) {
      const fields: Record<string, string[]> = {};
      for (const issue of error.issues.slice(0, 20)) {
        const path = issue.path.join('.') || 'file';
        (fields[path] ??= []).push(issue.message);
      }
      const [path, messages] = Object.entries(fields)[0]!;
      throw refused(
        `${subject} is not valid at ${path}: ${messages[0]}`,
        fields,
      );
    }
    if (error instanceof CurriculumPlanProblems) {
      const { problems } = error;
      const more = problems.length - 1;
      throw refused(
        `${subject} is not valid at ${problems[0]?.path ?? 'plan'}: ${error.message}.${more ? ` ${more} more ${more === 1 ? 'problem' : 'problems'} found.` : ''}`,
        problemFields(problems),
      );
    }
    if (error instanceof Error) {
      throw refused(`${subject} is not valid. ${error.message}.`);
    }
    throw error;
  }
}

function problemFields(problems: readonly CurriculumPlanProblem[]) {
  const fields: Record<string, string[]> = {};
  for (const { path, message } of problems.slice(0, listedProblems)) {
    (fields[path] ??= []).push(message);
  }
  return fields;
}

/**
 * Plan import, content loading and readback (migration 0180). Files are read
 * and verified before a write transaction opens; the database rechecks
 * authority, file metadata, rights and placement inside it.
 */
export function createCurriculumCommandService(
  database: Database,
  managedFiles: CurriculumContentVerifier,
) {
  const files = manifestReader(managedFiles);

  async function read(credential: string, input: unknown) {
    const body = readRequest.parse(input);
    const receipt = await withCommandAttributionBoundary(
      database,
      credential,
      true,
      async (sql, principal) =>
        requireVisibleResult(
          (
            await repository.readCurriculumPlan(sql, {
              sessionId: principal.sessionId,
              digest: principal.digest,
              ...body,
            })
          ).rows,
        ).receipt,
    );
    return parseNativeCurriculumPlan(receipt, body.importId);
  }

  return {
    async list(credential: string, operationId: string) {
      const rows = await withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql, principal) =>
          (
            await repository.listCurriculumPlanImports(sql, {
              sessionId: principal.sessionId,
              digest: principal.digest,
              operationId,
            })
          ).rows,
      );
      return {
        items: rows.map((row) => ({
          importId: row.import_id,
          packageKey: row.package_key,
          title: row.title,
          revision: row.revision,
          courseCount: row.course_count,
          contentCount: row.asset_count,
          loadedCount: row.loaded_count,
          createdAt: new Date(row.created_at).toISOString(),
        })),
        nextCursor: null,
      };
    },
    /** Everything an import of this plan would refuse. Writes nothing. */
    async check(credential: string, input: unknown) {
      const body = checkRequest.parse(input);
      const { plan, problems, warnings } = reviewCurriculumPlan(body.plan);
      const identity = z
        .object({
          packageKey: z.string(),
          revision: z.number().int().positive(),
        })
        .safeParse(body.plan).data;
      const latest = await withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql, principal) => {
          const query = {
            sessionId: principal.sessionId,
            digest: principal.digest,
            operationId: body.operationId,
          };
          // Also decides whether this person may import here at all.
          const { rows } = await repository.listCurriculumPlanImports(
            sql,
            query,
          );
          const newest = rows
            .filter((row) => row.package_key === identity?.packageKey)
            .sort((left, right) => right.revision - left.revision)[0];
          if (!newest) return null;
          const { receipt } = requireVisibleResult(
            (
              await repository.readCurriculumPlan(sql, {
                ...query,
                importId: newest.import_id,
              })
            ).rows,
          );
          return parseNativeCurriculumPlan(receipt, newest.import_id);
        },
      );
      const found = [...problems];
      let disposition: 'new' | 'revise' | 'replay' = 'new';
      let importId: string | null = null;
      let changes:
        ReturnType<typeof previewCurriculumImport>['changes'] | null = null;
      if (identity) {
        const lineage = checkRevision(
          identity.revision,
          plan && previewCurriculumImport(plan).planDigest,
          latest,
        );
        found.push(...lineage.problems);
        disposition = lineage.disposition;
        if (disposition === 'replay') importId = latest?.importId ?? null;
        if (plan && disposition === 'revise' && !lineage.problems.length) {
          changes = previewCurriculumImport(plan, latest?.plan).changes;
        }
      }
      return {
        valid: found.length === 0,
        problemCount: found.length,
        problems: found.slice(0, listedProblems),
        warnings: warnings.slice(0, listedProblems),
        disposition,
        importId,
        changes,
      };
    },
    async view(credential: string, input: unknown) {
      const body = readRequest.parse(input);
      const { receipt, releases } = await withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql, principal) => {
          const query = {
            sessionId: principal.sessionId,
            digest: principal.digest,
            ...body,
          };
          const { receipt } = requireVisibleResult(
            (await repository.readCurriculumPlan(sql, query)).rows,
          );
          const { rows } = await repository.readCurriculumPlanRelease(
            sql,
            query,
          );
          return { receipt, releases: rows };
        },
      );
      return curriculumPlanImportView(
        parseNativeCurriculumPlan(receipt, body.importId),
        releases,
      );
    },
    async review(credential: string, input: unknown) {
      const body = reviewRequest.parse(input);
      const reviewed = await withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) =>
          requireVisibleResult(
            (
              await repository.reviewCurriculumPlanCourse(sql, {
                sessionId: principal.sessionId,
                digest: principal.digest,
                operationId: body.operationId,
                importId: body.importId,
                courseVersionId: body.courseVersionId,
                decision: body.decision,
                contentDigest: body.contentDigest,
                reviewId: deterministicId([
                  'curriculum-plan-review',
                  body.idempotencyKey,
                  body.courseVersionId,
                ]),
              })
            ).rows,
          ),
      );
      return {
        reviewId: reviewed.review_id,
        courseVersionId: reviewed.course_version_id,
        decision: reviewed.decision,
      };
    },
    async discard(credential: string, input: unknown) {
      const body = readRequest.parse(input);
      const discarded = await withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) =>
          requireVisibleResult(
            (
              await repository.discardCurriculumPlanImport(sql, {
                sessionId: principal.sessionId,
                digest: principal.digest,
                ...body,
              })
            ).rows,
          ),
      );
      return { importId: discarded.import_id, replayed: discarded.replayed };
    },
    async scaffold(credential: string, input: unknown) {
      const { replacedAssetKeys = [], ...body } = importRequest.parse(input);
      const prepared = await checked('The plan', () =>
        prepareManagedCurriculumScaffold(
          files,
          credential,
          body.operationId,
          body.uploadId,
        ),
      );
      const receipt = await withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const command = {
            sessionId: principal.sessionId,
            digest: principal.digest,
          };
          if (
            prepared.plan.lessons.some((lesson) =>
              lesson.activities?.some((activity) => activity.link),
            ) &&
            !(await hasLessonDetails(sql))
          ) {
            throw new ApiError(
              503,
              'unavailable',
              'Plans with links cannot be imported yet. Try again later.',
            );
          }
          if (
            prepared.plan.lessons.some(
              (lesson) => lesson.facilitatorGuide ?? lesson.staffAssetKeys,
            ) &&
            !(await hasLessonStaffContent(sql))
          ) {
            throw new ApiError(
              503,
              'unavailable',
              'Plans with staff files or facilitator guides cannot be imported yet. Try again later.',
            );
          }
          if (
            describesCourse(prepared.plan) &&
            !(await hasCourseDetails(sql))
          ) {
            throw new ApiError(
              503,
              'unavailable',
              'Plans with course details, optional lessons, explanations or question goals cannot be imported yet. Try again later.',
            );
          }
          const scaffolded = writeReceipt.parse(
            requireVisibleResult(
              (
                await repository.scaffoldCurriculumPlan(sql, {
                  ...command,
                  operationId: body.operationId,
                  // Used only for a new import; a replay returns the first.
                  importId: randomUUID(),
                  rightsGrantId: body.rightsGrantId,
                  ...prepared,
                })
              ).rows,
            ).receipt,
          );
          // A replay must not undo what authors wrote since the import.
          if (!scaffolded.replayed) {
            await repository.writeScaffoldLessonContent(
              sql,
              command,
              prepared.compiled.candidates,
            );
            // Files the new revision still plans need not be loaded again.
            if (prepared.plan.revision > 1) {
              await repository.carryCurriculumPlanContent(sql, {
                ...command,
                operationId: body.operationId,
                importId: scaffolded.importId,
                replacedAssetKeys,
              });
            }
          }
          return scaffolded;
        },
      );
      return { importId: receipt.importId, replayed: receipt.replayed };
    },
    async fulfill(credential: string, input: unknown) {
      const body = batchRequest.parse(input);
      const imported = await read(credential, {
        operationId: body.operationId,
        importId: body.planImportId,
      });
      if (!imported.sourceRightsCurrent) {
        throw refused('The rights to the imported plan are no longer current.');
      }
      const prepared = await checked('The content list', () =>
        verifyManagedCurriculumBatch(
          files,
          credential,
          body.operationId,
          body.uploadId,
          imported.plan,
        ),
      );
      if (prepared.organizationId !== imported.publisherId) {
        throw new Error('Imported curriculum publisher mismatch');
      }
      const receipt = await withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) =>
          writeReceipt.parse(
            requireVisibleResult(
              (
                await repository.fulfillCurriculumContent(sql, {
                  sessionId: principal.sessionId,
                  digest: principal.digest,
                  operationId: body.operationId,
                  planImportId: body.planImportId,
                  batchImportId: deterministicId([
                    'curriculum-content-import',
                    body.planImportId,
                    prepared.sourceAssetId,
                    prepared.sourceDigest,
                  ]),
                  rightsGrantId: body.rightsGrantId,
                  ...prepared,
                })
              ).rows,
            ).receipt,
          ),
      );
      return {
        contentImportId: receipt.importId,
        contentCount: prepared.batch.assets.length,
        replayed: receipt.replayed,
      };
    },
  };
}
