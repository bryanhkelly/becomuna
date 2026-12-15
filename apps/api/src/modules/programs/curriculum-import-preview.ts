import { createHash } from 'node:crypto';
import { z } from 'zod';
import {
  type CurriculumPlan,
  validateCurriculumPlan,
} from './curriculum-plan.js';

const stableKey = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/);
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const batchSchema = z.strictObject({
  schemaVersion: z.literal('curriculum-content-batch/v1'),
  packageKey: stableKey,
  planRevision: z.number().int().positive(),
  planDigest: digest,
  batchKey: stableKey,
  assets: z
    .array(
      z.strictObject({
        assetKey: stableKey,
        kind: z.string().min(1).max(64),
        assetId: z.uuid(),
        digest,
        rightsGrantId: z.uuid(),
      }),
    )
    .min(1)
    .max(1000),
});

function hash(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function changes<T extends { key: string }>(
  current: readonly T[],
  next: readonly T[],
) {
  const existing = new Map(current.map((item) => [item.key, item]));
  const incoming = new Set(next.map((item) => item.key));
  return {
    added: next
      .filter((item) => !existing.has(item.key))
      .map((item) => item.key),
    changed: next
      .filter(
        (item) =>
          existing.has(item.key) && hash(existing.get(item.key)) !== hash(item),
      )
      .map((item) => item.key),
    removed: current
      .filter((item) => !incoming.has(item.key))
      .map((item) => item.key),
  };
}

/** Read-only proposal. The supplied prior plan is not an authoritative database head. */
export function previewCurriculumImport(input: unknown, prior?: unknown) {
  const plan = validateCurriculumPlan(input);
  const planDigest = hash(plan);
  const current =
    prior === undefined ? undefined : validateCurriculumPlan(prior);
  if (current && current.packageKey !== plan.packageKey) {
    throw new Error('Package identity mismatch');
  }
  if (current && plan.revision < current.revision) {
    throw new Error('Stale plan revision');
  }
  if (
    current &&
    plan.revision === current.revision &&
    planDigest !== hash(current)
  ) {
    throw new Error('Conflicting plan revision');
  }
  if (current && plan.revision - current.revision > 1) {
    throw new Error('Missing intermediate plan revision');
  }
  return {
    packageKey: plan.packageKey,
    revision: plan.revision,
    planDigest,
    disposition: current
      ? plan.revision === current.revision
        ? ('replay' as const)
        : ('revise' as const)
      : ('scaffold' as const),
    changes: {
      courses: changes(current?.courses ?? [], plan.courses),
      modules: changes(current?.modules ?? [], plan.modules),
      lessons: changes(current?.lessons ?? [], plan.lessons),
      assets: changes(current?.assets ?? [], plan.assets),
    },
    delivery: plan.courses.flatMap((course) =>
      course.deliveryPlans.map((delivery) => ({
        courseKey: course.key,
        deliveryKey: delivery.key,
        mode: delivery.mode,
        sessionCount: delivery.sessions.length,
        requiredAssetKeys: delivery.requiredAssetKeys,
        optionalAssetKeys: delivery.optionalAssetKeys,
      })),
    ),
    authorityVerified: false as const,
    publicationAuthorized: false as const,
  };
}

/** Match external content metadata only. Files, rights and actual bytes require native checks. */
export function previewCurriculumContentBatch(
  input: unknown,
  planInput: unknown,
) {
  const plan: CurriculumPlan = validateCurriculumPlan(planInput);
  const batch = batchSchema.parse(input);
  if (
    batch.packageKey !== plan.packageKey ||
    batch.planRevision !== plan.revision ||
    batch.planDigest !== hash(plan)
  ) {
    throw new Error('Content batch does not match the exact plan revision');
  }
  const planned = new Map(plan.assets.map((asset) => [asset.key, asset]));
  const seen = new Set<string>();
  for (const asset of batch.assets) {
    if (seen.has(asset.assetKey)) {
      throw new Error('Duplicate content batch asset key');
    }
    seen.add(asset.assetKey);
    const requirement = planned.get(asset.assetKey);
    if (!requirement || requirement.kind !== asset.kind) {
      throw new Error('Unknown asset requirement or mismatched kind');
    }
  }
  return {
    batchKey: batch.batchKey,
    batchDigest: hash(batch),
    batch,
    planDigest: batch.planDigest,
    proposedMatches: batch.assets,
    untouchedAssetKeys: plan.assets
      .filter((asset) => !seen.has(asset.key))
      .map((asset) => asset.key),
    bytesVerified: false as const,
    rightsVerified: false as const,
    publicationAuthorized: false as const,
  };
}
