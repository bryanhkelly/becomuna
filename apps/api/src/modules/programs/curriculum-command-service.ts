import { z } from 'zod';
import type { Database } from '../../foundation/database.js';
import { withCommandAttributionBoundary } from '../../foundation/context.js';
import { ApiError, requireVisibleResult } from '../../foundation/errors.js';
import { deterministicId } from '../../foundation/identity.js';
import { previewCurriculumImport } from './curriculum-import-preview.js';
import { validateCurriculumPlan } from './curriculum-plan.js';
import { projectCurriculumReadiness } from './curriculum-readiness.js';
import {
  type CurriculumContentVerifier,
  prepareManagedCurriculumScaffold,
  verifyManagedCurriculumBatch,
} from './curriculum-managed-import.js';
import * as repository from './repository.js';

const digest = z.string().regex(/^[a-f0-9]{64}$/);
const request = z.strictObject({
  operationId: z.uuid(),
  uploadId: z.uuid(),
  rightsGrantId: z.uuid(),
});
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

/** Derived display readiness, never a release gate. */
export function projectNativeCurriculumReadiness(
  input: unknown,
  importId: string,
) {
  const receipt = parseNativeCurriculumPlan(input, importId);
  return projectCurriculumReadiness(receipt.plan, {
    planDigest: receipt.planDigest,
    items: receipt.inventory.flatMap((item) =>
      item.assetId && item.digest
        ? [
            {
              assetKey: item.assetKey,
              assetId: item.assetId,
              digest: item.digest,
              bytesVerified: item.bytesReverified,
              rightsCurrent: receipt.sourceRightsCurrent && item.rightsCurrent,
              editorialApproved: item.editorialApproved,
              nativePlacementComplete: item.nativePlacementComplete,
            },
          ]
        : [],
    ),
  });
}

type NativeCurriculumPlan = ReturnType<typeof parseNativeCurriculumPlan>;

function contentState(item: NativeCurriculumPlan['inventory'][number]) {
  if (!item.receiptPresent) return 'planned' as const;
  if (!item.rightsCurrent || !item.managedActivationVerified) {
    return 'rights_lapsed' as const;
  }
  return item.nativePlacementComplete
    ? ('loaded' as const)
    : ('placement_missing' as const);
}

/** What an author sees of an import. Loaded is not approved or published. */
export function curriculumPlanImportView(receipt: NativeCurriculumPlan) {
  const { plan } = receipt;
  const items = new Map(receipt.inventory.map((item) => [item.assetKey, item]));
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
    publicationAuthorized: receipt.publicationAuthorized,
    courses: receipt.courses.map((course, index) => ({
      ...course,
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
    if (error instanceof Error) {
      throw refused(`${subject} is not valid. ${error.message}.`);
    }
    throw error;
  }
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
    async view(credential: string, input: unknown) {
      return curriculumPlanImportView(await read(credential, input));
    },
    async scaffold(credential: string, input: unknown) {
      const body = request.parse(input);
      const prepared = await checked('The plan', () =>
        prepareManagedCurriculumScaffold(
          files,
          credential,
          body.operationId,
          body.uploadId,
        ),
      );
      if (prepared.plan.revision !== 1) {
        throw refused(
          'Only the first revision of a plan can be imported. Set the revision to 1.',
        );
      }
      const blocker = prepared.compiled.blockers[0];
      if (blocker) {
        throw refused(
          `Every lesson needs at least one activity. Lesson ${blocker.lessonKey} in course ${blocker.courseKey} has none.`,
        );
      }
      const receipt = await withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) =>
          writeReceipt.parse(
            requireVisibleResult(
              (
                await repository.scaffoldCurriculumPlan(sql, {
                  sessionId: principal.sessionId,
                  digest: principal.digest,
                  operationId: body.operationId,
                  importId: deterministicId([
                    'curriculum-plan-import',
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
