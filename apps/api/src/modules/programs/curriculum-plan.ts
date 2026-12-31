import { z } from 'zod';

const key = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/);
const title = z.string().trim().min(1).max(300);
const keys = z.array(key).max(2000);
// The native lesson content limit.
const longText = z.string().trim().min(1).max(20_000);
const mode = z.enum([
  'onsite',
  'online_live',
  'self_paced',
  'blended',
  'facilitated',
]);
const planSchema = z.strictObject({
  schemaVersion: z.literal('curriculum-plan/v1'),
  packageKey: key,
  revision: z.number().int().positive(),
  title,
  modules: z
    .array(z.strictObject({ key, title, lessonKeys: keys.min(1) }))
    .min(1)
    .max(1000),
  lessons: z
    .array(
      z.strictObject({
        key,
        title,
        objectives: z.array(z.string().trim().min(1).max(2000)).min(1).max(50),
        assetKeys: keys,
        // For staff only; learners never receive it.
        teacherGuide: longText.optional(),
        activities: z
          .array(
            z.strictObject({
              key,
              title,
              kind: z.enum([
                'reading',
                'video',
                'exercise',
                'discussion',
                'project',
                'practice',
                'other',
              ]),
              assetKeys: keys,
              instructions: longText.optional(),
            }),
          )
          .min(1)
          .max(200)
          .optional(),
      }),
    )
    .min(1)
    .max(2000),
  assets: z
    .array(
      z.strictObject({
        key,
        title,
        kind: z.enum([
          'reading',
          'presentation',
          'video',
          'audio',
          'transcript',
          'captions',
          'image',
          'assessment',
          'activity',
          'guide',
          'other',
        ]),
      }),
    )
    .max(10000),
  courses: z
    .array(
      z.strictObject({
        key,
        title,
        moduleKeys: keys.min(1),
        lessonKeys: keys.min(1).optional(),
        assetKeys: keys.optional(),
        deliveryPlans: z
          .array(
            z.strictObject({
              key,
              mode,
              sessions: z
                .array(
                  z.strictObject({
                    key,
                    title,
                    minutes: z.number().int().positive().max(1440),
                    lessonKeys: keys,
                  }),
                )
                .max(100),
              requiredAssetKeys: keys,
              optionalAssetKeys: keys,
            }),
          )
          .min(1)
          .max(20),
      }),
    )
    .min(1)
    .max(200),
});

export type CurriculumPlan = z.infer<typeof planSchema>;

function indexKeys<T extends { key: string }>(
  records: readonly T[],
  context: string,
): Map<string, T> {
  const result = new Map<string, T>();
  for (const record of records) {
    if (result.has(record.key)) {
      throw new Error(`Duplicate key in ${context}: ${record.key}`);
    }
    result.set(record.key, record);
  }
  return result;
}

function checkReferences(
  references: readonly string[],
  available: { has(key: string): boolean },
  context: string,
): void {
  const seen = new Set<string>();
  for (const reference of references) {
    if (seen.has(reference)) {
      throw new Error(`Duplicate reference in ${context}: ${reference}`);
    }
    if (!available.has(reference)) {
      throw new Error(`Unknown reference in ${context}: ${reference}`);
    }
    seen.add(reference);
  }
}

/** Pure plan validation. Does not authorize rights, resolve native IDs or write data. */
export function validateCurriculumPlan(input: unknown): CurriculumPlan {
  const plan = planSchema.parse(input);
  const modules = indexKeys(plan.modules, 'modules');
  const lessons = indexKeys(plan.lessons, 'lessons');
  const assets = indexKeys(plan.assets, 'assets');
  indexKeys(plan.courses, 'courses');

  for (const lesson of plan.lessons) {
    checkReferences(lesson.assetKeys, assets, lesson.key);
    const activities = lesson.activities ?? [];
    indexKeys(activities, lesson.key);
    const lessonAssets = new Set(lesson.assetKeys);
    for (const activity of activities) {
      checkReferences(activity.assetKeys, lessonAssets, activity.key);
    }
  }
  for (const module of plan.modules) {
    checkReferences(module.lessonKeys, lessons, module.key);
  }
  for (const course of plan.courses) {
    checkReferences(course.moduleKeys, modules, course.key);
    const moduleLessons = new Set(
      course.moduleKeys.flatMap((id) => modules.get(id)!.lessonKeys),
    );
    if (course.lessonKeys) {
      checkReferences(course.lessonKeys, moduleLessons, course.key);
      const selected = new Set(course.lessonKeys);
      for (const moduleKey of course.moduleKeys) {
        if (
          !modules.get(moduleKey)!.lessonKeys.some((id) => selected.has(id))
        ) {
          throw new Error(`Module has no selected lesson: ${moduleKey}`);
        }
      }
    }
    const courseLessons = new Set(course.lessonKeys ?? moduleLessons);
    checkReferences(course.assetKeys ?? [], assets, course.key);
    const courseAssets = new Set([
      ...[...courseLessons].flatMap((id) => lessons.get(id)!.assetKeys),
      ...(course.assetKeys ?? []),
    ]);
    indexKeys(course.deliveryPlans, course.key);
    for (const delivery of course.deliveryPlans) {
      indexKeys(delivery.sessions, delivery.key);
      if (delivery.mode === 'self_paced' && delivery.sessions.length > 0) {
        throw new Error('Self-paced delivery cannot define live sessions');
      }
      for (const session of delivery.sessions) {
        checkReferences(session.lessonKeys, courseLessons, session.key);
      }
      checkReferences(delivery.requiredAssetKeys, courseAssets, delivery.key);
      checkReferences(delivery.optionalAssetKeys, courseAssets, delivery.key);
      const required = new Set(delivery.requiredAssetKeys);
      if (delivery.optionalAssetKeys.some((id) => required.has(id))) {
        throw new Error('An asset cannot be both required and optional');
      }
    }
  }
  return plan;
}

const readingContent = [
  'reading',
  'guide',
  'transcript',
  'captions',
  'assessment',
];
const taskContent = [
  'presentation',
  'image',
  'guide',
  'assessment',
  'activity',
  'other',
  'reading',
];

/** The placement rule of migration 0185, curriculum_plan_placement_accepts. */
export function activityHolds(
  activityKind: string,
  assetKind: string,
): boolean {
  if (activityKind === 'reading') return readingContent.includes(assetKind);
  if (activityKind === 'video') return ['video', 'audio'].includes(assetKind);
  return taskContent.includes(assetKind);
}

/**
 * Required content that could never load, so its course could never be
 * published. An import cannot be replaced, so this is refused before one.
 * Not part of validation: plans imported earlier must still be readable.
 */
export function unloadableRequiredContent(plan: CurriculumPlan): string[] {
  const modules = new Map(plan.modules.map((item) => [item.key, item]));
  const lessons = new Map(plan.lessons.map((item) => [item.key, item]));
  const kinds = new Map(plan.assets.map((item) => [item.key, item.kind]));
  const problems = new Set<string>();
  for (const course of plan.courses) {
    const courseLessons = new Set(
      course.lessonKeys ??
        course.moduleKeys.flatMap((id) => modules.get(id)!.lessonKeys),
    );
    const placed = new Set(
      [...courseLessons].flatMap((id) =>
        (lessons.get(id)!.activities ?? []).flatMap((item) => item.assetKeys),
      ),
    );
    for (const asset of course.deliveryPlans.flatMap(
      (delivery) => delivery.requiredAssetKeys,
    )) {
      if (!placed.has(asset)) {
        problems.add(
          `Course ${course.key} requires ${asset}, but none of its activities holds it`,
        );
      }
      // Every placement in the plan must accept the file, not only this course's.
      for (const lesson of plan.lessons) {
        for (const activity of lesson.activities ?? []) {
          if (
            activity.assetKeys.includes(asset) &&
            !activityHolds(activity.kind, kinds.get(asset)!)
          ) {
            problems.add(
              `${asset} is required, but the ${activity.kind} activity ${activity.key} in lesson ${lesson.key} cannot hold a ${kinds.get(asset)}`,
            );
          }
        }
      }
    }
  }
  return [...problems];
}
