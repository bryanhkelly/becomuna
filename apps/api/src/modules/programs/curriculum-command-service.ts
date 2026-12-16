import { z } from 'zod';
import type { Database } from '../../foundation/database.js';
import { withCommandAttributionBoundary } from '../../foundation/context.js';
import { requireVisibleResult } from '../../foundation/errors.js';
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
});
const planReceipt = z.object({
  importId: z.uuid(),
  publisherId: z.uuid(),
  packageKey: z.string(),
  revision: z.number().int().positive(),
  planDigest: digest,
  plan: z.unknown(),
  sourceRightsCurrent: z.boolean(),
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

/**
 * Internal composition prepared for allocated database commands.
 * Not registered in app.ts or HTTP routes; candidate commands are unavailable
 * outside the rollback rehearsal until the coordinator activates them.
 */
export function createCurriculumCommandService(
  database: Database,
  files: CurriculumContentVerifier,
) {
  async function read(credential: string, input: unknown) {
    const body = readRequest.parse(input);
    const receipt = await withCommandAttributionBoundary(
      database,
      credential,
      true,
      async (sql, principal) =>
        requireVisibleResult(
          (
            await repository.readCurriculumPlanCandidate(sql, {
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
    read,
    async readiness(credential: string, input: unknown) {
      const receipt = await read(credential, input);
      return {
        receipt,
        readiness: projectNativeCurriculumReadiness(receipt, receipt.importId),
      };
    },
    async scaffold(credential: string, input: unknown) {
      const body = request.parse(input);
      const prepared = await prepareManagedCurriculumScaffold(
        files,
        credential,
        body.operationId,
        body.uploadId,
      );
      if (
        !prepared.compiled.structurallyComplete ||
        prepared.plan.revision !== 1
      ) {
        throw new Error('Initial curriculum scaffold is incomplete');
      }
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) =>
          writeReceipt.parse(
            requireVisibleResult(
              (
                await repository.scaffoldCurriculumPlanCandidate(sql, {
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
    },
    async fulfill(credential: string, input: unknown) {
      const body = batchRequest.parse(input);
      const imported = await read(credential, {
        operationId: body.operationId,
        importId: body.planImportId,
      });
      if (!imported.sourceRightsCurrent) {
        throw new Error('Imported curriculum source rights are not current');
      }
      const prepared = await verifyManagedCurriculumBatch(
        files,
        credential,
        body.operationId,
        body.uploadId,
        imported.plan,
      );
      if (prepared.organizationId !== imported.publisherId) {
        throw new Error('Imported curriculum publisher mismatch');
      }
      // External storage I/O finishes before opening the write transaction.
      // The native command rechecks the pinned plan, records, rights and locks.
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) =>
          writeReceipt.parse(
            requireVisibleResult(
              (
                await repository.fulfillCurriculumContentCandidate(sql, {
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
    },
  };
}
