import { z } from 'zod';
import { previewCurriculumImport } from './curriculum-import-preview.js';
import { validateCurriculumPlan } from './curriculum-plan.js';

const evidenceSchema = z.strictObject({
  planDigest: z.string().regex(/^[a-f0-9]{64}$/),
  items: z
    .array(
      z.strictObject({
        assetKey: z.string(),
        assetId: z.uuid(),
        digest: z.string().regex(/^[a-f0-9]{64}$/),
        bytesVerified: z.boolean(),
        rightsCurrent: z.boolean(),
        editorialApproved: z.boolean(),
        nativePlacementComplete: z.boolean(),
      }),
    )
    .max(10000),
});

/**
 * Private projection of delivery readiness, not an authorization decision.
 * A future scoped read command must derive evidence from native records;
 * neither a publisher manifest nor an upload receipt proves approval.
 */
export function projectCurriculumReadiness(
  input: unknown,
  evidenceInput: unknown,
) {
  const plan = validateCurriculumPlan(input);
  const preview = previewCurriculumImport(plan);
  const evidence = evidenceSchema.parse(evidenceInput);
  if (evidence.planDigest !== preview.planDigest) {
    throw new Error('Readiness evidence does not match the plan revision');
  }
  const assets = new Set(plan.assets.map((asset) => asset.key));
  const byKey = new Map<string, (typeof evidence.items)[number]>();
  for (const item of evidence.items) {
    if (!assets.has(item.assetKey) || byKey.has(item.assetKey)) {
      throw new Error('Unknown or duplicate readiness evidence');
    }
    byKey.set(item.assetKey, item);
  }
  function status(assetKey: string) {
    const item = byKey.get(assetKey);
    if (!item) return 'missing' as const;
    if (!item.bytesVerified) return 'unverified' as const;
    if (!item.rightsCurrent) return 'rights_blocked' as const;
    if (!item.editorialApproved) return 'review_pending' as const;
    if (!item.nativePlacementComplete) return 'placement_pending' as const;
    return 'ready' as const;
  }
  const modules = new Map(plan.modules.map((module) => [module.key, module]));
  const lessons = new Map(plan.lessons.map((lesson) => [lesson.key, lesson]));
  return {
    packageKey: plan.packageKey,
    planDigest: preview.planDigest,
    revision: plan.revision,
    courses: plan.courses.map((course) => {
      const selected = new Set(
        course.lessonKeys ??
          course.moduleKeys.flatMap((key) => modules.get(key)!.lessonKeys),
      );
      const missingActivities = [...selected].filter(
        (key) => !lessons.get(key)!.activities?.length,
      );
      return {
        courseKey: course.key,
        deliveryPlans: course.deliveryPlans.map((delivery) => {
          const required = delivery.requiredAssetKeys.map((assetKey) => ({
            assetKey,
            status: status(assetKey),
          }));
          const optional = delivery.optionalAssetKeys.map((assetKey) => ({
            assetKey,
            status: status(assetKey),
          }));
          const blockers = required.filter((item) => item.status !== 'ready');
          return {
            deliveryKey: delivery.key,
            mode: delivery.mode,
            required,
            optional,
            missingActivities,
            blockers,
            contentReady:
              blockers.length === 0 && missingActivities.length === 0,
            publicationAuthorized: false as const,
          };
        }),
      };
    }),
    authorityVerified: false as const,
    publicationAuthorized: false as const,
  };
}
