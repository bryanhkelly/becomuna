import { z } from 'zod';
import {
  key,
  plannedAssessment,
  plannedAssignment,
  plannedGrading,
  plannedWorkProblems,
  plannedWorkWarnings,
  title,
} from './curriculum-plan-work.js';

const keys = z.array(key).max(2000);
// The native lesson content limit.
const longText = z.string().trim().min(1).max(20_000);
/** A web address an activity may send learners to. */
export const activityLinkPattern = '^https://[^\\s<>"]+$';
export const activityLinkMaximum = 2000;
const link = z
  .string()
  .trim()
  .max(activityLinkMaximum)
  .regex(new RegExp(activityLinkPattern), 'Use one complete https address');
const mode = z.enum([
  'onsite',
  'online_live',
  'self_paced',
  'blended',
  'facilitated',
]);
/** Estimated time, up to 10,000 hours. */
const estimatedMinutes = z.number().int().positive().max(600_000);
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
        // False when a class may leave the lesson out.
        required: z.boolean().optional(),
        // For staff only; learners never receive it.
        teacherGuide: longText.optional(),
        // For whoever runs the room when the teacher is online or absent.
        facilitatorGuide: longText.optional(),
        // Files for staff. No activity holds them and learners never get them.
        staffAssetKeys: keys.min(1).optional(),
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
              link: link.optional(),
            }),
          )
          .min(1)
          .max(200)
          .optional(),
        // Work that is handed in, scored and counted in a class's grades.
        assignments: z.array(plannedAssignment).min(1).max(20).optional(),
        assessments: z.array(plannedAssessment).min(1).max(20).optional(),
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
        grading: plannedGrading.optional(),
        // A language tag such as en or es. English when left out.
        language: z
          .string()
          .max(35)
          .regex(
            /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/,
            'Use a language tag such as en or es',
          )
          .optional(),
        details: z
          .strictObject({
            description: z.string().trim().min(1).max(5000).optional(),
            audience: z.string().trim().min(1).max(500).optional(),
            // What a learner should know or have done first.
            prerequisites: z.string().trim().min(1).max(2000).optional(),
            minutes: estimatedMinutes.optional(),
            recommendedCredits: z
              .number()
              .positive()
              .max(999)
              .refine(
                (value) => Number(value.toFixed(2)) === value,
                'Use at most two decimals',
              )
              .optional(),
            aiAssisted: z.boolean().optional(),
          })
          .refine(
            (details) => Object.keys(details).length > 0,
            'Say something about the course, or leave details out',
          )
          .optional(),
        deliveryPlans: z
          .array(
            z.strictObject({
              key,
              mode,
              minutes: estimatedMinutes.optional(),
              sessions: z
                .array(
                  z.strictObject({
                    key,
                    title,
                    minutes: z.number().int().positive().max(1440),
                    // Only in a blended plan.
                    place: z.enum(['online', 'room']).optional(),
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

/** One thing to correct, and where in the plan it is. */
export interface CurriculumPlanProblem {
  path: string;
  message: string;
}

/** Everything found wrong with a plan, not only the first problem. */
export class CurriculumPlanProblems extends Error {
  constructor(readonly problems: readonly CurriculumPlanProblem[]) {
    super(problems[0]?.message ?? 'The plan is not valid');
  }
}

const loose = z.string();
const looseKeys = z.array(loose);
// The parts of a plan that refer to each other. A plan with a missing title
// or an unknown field can still have its references checked.
const referenceSchema = z.object({
  modules: z.array(z.object({ key: loose, lessonKeys: looseKeys })),
  lessons: z.array(
    z.object({
      key: loose,
      assetKeys: looseKeys,
      staffAssetKeys: looseKeys.optional(),
      activities: z
        .array(z.object({ key: loose, kind: loose, assetKeys: looseKeys }))
        .optional(),
    }),
  ),
  assets: z.array(z.object({ key: loose, kind: loose })),
  courses: z.array(
    z.object({
      key: loose,
      moduleKeys: looseKeys,
      lessonKeys: looseKeys.optional(),
      assetKeys: looseKeys.optional(),
      deliveryPlans: z.array(
        z.object({
          key: loose,
          mode: loose,
          sessions: z.array(
            z.object({
              key: loose,
              lessonKeys: looseKeys,
              place: loose.optional(),
            }),
          ),
          requiredAssetKeys: looseKeys,
          optionalAssetKeys: looseKeys,
        }),
      ),
    }),
  ),
});
type PlanReferences = z.infer<typeof referenceSchema>;

function referenceProblems(plan: PlanReferences): CurriculumPlanProblem[] {
  const problems: CurriculumPlanProblem[] = [];
  const report = (path: string, message: string) =>
    problems.push({ path, message });
  function indexKeys<T extends { key: string }>(
    records: readonly T[],
    path: string,
    context: string,
  ) {
    const result = new Map<string, T>();
    records.forEach((record, index) => {
      if (result.has(record.key)) {
        report(
          `${path}.${index}.key`,
          `Duplicate key in ${context}: ${record.key}`,
        );
      } else {
        result.set(record.key, record);
      }
    });
    return result;
  }
  function checkReferences(
    references: readonly string[],
    available: { has(key: string): boolean },
    path: string,
    context: string,
  ) {
    const seen = new Set<string>();
    references.forEach((reference, index) => {
      if (seen.has(reference)) {
        report(
          `${path}.${index}`,
          `Duplicate reference in ${context}: ${reference}`,
        );
      } else if (!available.has(reference)) {
        report(
          `${path}.${index}`,
          `Unknown reference in ${context}: ${reference}`,
        );
      }
      seen.add(reference);
    });
  }

  const modules = indexKeys(plan.modules, 'modules', 'modules');
  const lessons = indexKeys(plan.lessons, 'lessons', 'lessons');
  const assets = indexKeys(plan.assets, 'assets', 'assets');
  indexKeys(plan.courses, 'courses', 'courses');

  const forLearners = new Map(
    plan.lessons.flatMap((lesson) =>
      lesson.assetKeys.map((id) => [id, lesson.key] as const),
    ),
  );
  plan.lessons.forEach((lesson, lessonIndex) => {
    const path = `lessons.${lessonIndex}`;
    checkReferences(lesson.assetKeys, assets, `${path}.assetKeys`, lesson.key);
    const staffKeys = lesson.staffAssetKeys ?? [];
    checkReferences(staffKeys, assets, `${path}.staffAssetKeys`, lesson.key);
    staffKeys.forEach((id, index) => {
      const shared = forLearners.get(id);
      if (shared !== undefined) {
        report(
          `${path}.staffAssetKeys.${index}`,
          `${id} is a learner file of lesson ${shared}, so it cannot be a staff file. Give staff their own copy with its own key`,
        );
      }
    });
    const activities = lesson.activities ?? [];
    indexKeys(activities, `${path}.activities`, lesson.key);
    const lessonAssets = new Set(lesson.assetKeys);
    activities.forEach((activity, index) =>
      checkReferences(
        activity.assetKeys,
        lessonAssets,
        `${path}.activities.${index}.assetKeys`,
        activity.key,
      ),
    );
  });
  plan.modules.forEach((module, index) =>
    checkReferences(
      module.lessonKeys,
      lessons,
      `modules.${index}.lessonKeys`,
      module.key,
    ),
  );
  plan.courses.forEach((course, courseIndex) => {
    const path = `courses.${courseIndex}`;
    checkReferences(
      course.moduleKeys,
      modules,
      `${path}.moduleKeys`,
      course.key,
    );
    const moduleLessons = new Set(
      course.moduleKeys.flatMap((id) => modules.get(id)?.lessonKeys ?? []),
    );
    if (course.lessonKeys) {
      checkReferences(
        course.lessonKeys,
        moduleLessons,
        `${path}.lessonKeys`,
        course.key,
      );
      const selected = new Set(course.lessonKeys);
      for (const moduleKey of course.moduleKeys) {
        const module = modules.get(moduleKey);
        if (module && !module.lessonKeys.some((id) => selected.has(id))) {
          report(
            `${path}.lessonKeys`,
            `Module has no selected lesson: ${moduleKey}`,
          );
        }
      }
    }
    const courseLessons = new Set(course.lessonKeys ?? moduleLessons);
    checkReferences(
      course.assetKeys ?? [],
      assets,
      `${path}.assetKeys`,
      course.key,
    );
    const courseAssets = new Set([
      ...[...courseLessons].flatMap((id) => [
        ...(lessons.get(id)?.assetKeys ?? []),
        ...(lessons.get(id)?.staffAssetKeys ?? []),
      ]),
      ...(course.assetKeys ?? []),
    ]);
    indexKeys(course.deliveryPlans, `${path}.deliveryPlans`, course.key);
    course.deliveryPlans.forEach((delivery, deliveryIndex) => {
      const at = `${path}.deliveryPlans.${deliveryIndex}`;
      indexKeys(delivery.sessions, `${at}.sessions`, delivery.key);
      if (delivery.mode === 'self_paced' && delivery.sessions.length > 0) {
        report(
          `${at}.sessions`,
          'Self-paced delivery cannot define live sessions',
        );
      }
      delivery.sessions.forEach((session, index) => {
        checkReferences(
          session.lessonKeys,
          courseLessons,
          `${at}.sessions.${index}.lessonKeys`,
          session.key,
        );
        if (session.place !== undefined && delivery.mode !== 'blended') {
          report(
            `${at}.sessions.${index}.place`,
            'Only a blended plan says where each session is',
          );
        }
      });
      checkReferences(
        delivery.requiredAssetKeys,
        courseAssets,
        `${at}.requiredAssetKeys`,
        delivery.key,
      );
      checkReferences(
        delivery.optionalAssetKeys,
        courseAssets,
        `${at}.optionalAssetKeys`,
        delivery.key,
      );
      const required = new Set(delivery.requiredAssetKeys);
      if (delivery.optionalAssetKeys.some((id) => required.has(id))) {
        report(
          `${at}.optionalAssetKeys`,
          'An asset cannot be both required and optional',
        );
      }
    });
  });
  return problems;
}

function inspect(input: unknown) {
  const parsed = planSchema.safeParse(input);
  const references = parsed.success ? parsed : referenceSchema.safeParse(input);
  return {
    parsed,
    problems: [
      ...(parsed.error?.issues ?? []).map((issue) => ({
        path: issue.path.join('.') || 'plan',
        message: issue.message,
      })),
      ...(references.success ? referenceProblems(references.data) : []),
      ...(parsed.success ? plannedWorkProblems(parsed.data) : []),
    ],
  };
}

/** Pure plan validation. Does not authorize rights, resolve native IDs or write data. */
export function validateCurriculumPlan(input: unknown): CurriculumPlan {
  const { parsed, problems } = inspect(input);
  if (!parsed.success) throw parsed.error;
  if (problems.length) throw new CurriculumPlanProblems(problems);
  return parsed.data;
}

/**
 * Everything that would stop a new import, and what its author should know.
 * Stricter than validation: plans imported earlier must still be readable.
 */
export function reviewCurriculumPlan(input: unknown): {
  plan: CurriculumPlan | null;
  problems: CurriculumPlanProblem[];
  warnings: CurriculumPlanProblem[];
} {
  const { parsed, problems } = inspect(input);
  if (!parsed.success || problems.length) {
    return { plan: null, problems, warnings: [] };
  }
  const plan = parsed.data;
  const warnings: CurriculumPlanProblem[] = [];
  const modules = new Map(plan.modules.map((item) => [item.key, item]));
  const taught = new Set(
    plan.courses.flatMap(
      (course) =>
        course.lessonKeys ??
        course.moduleKeys.flatMap((id) => modules.get(id)!.lessonKeys),
    ),
  );
  plan.lessons.forEach((lesson, index) => {
    const path = `lessons.${index}`;
    if (!taught.has(lesson.key)) {
      warnings.push({ path, message: `No course uses lesson ${lesson.key}` });
    } else if (!lesson.activities?.length) {
      problems.push({
        path: `${path}.activities`,
        message: `Every lesson needs at least one activity. Lesson ${lesson.key} has none`,
      });
    }
  });
  for (const message of unloadableRequiredContent(plan)) {
    problems.push({ path: 'courses', message });
  }
  const required = new Set(
    plan.courses.flatMap((course) =>
      course.deliveryPlans.flatMap((delivery) => delivery.requiredAssetKeys),
    ),
  );
  const activities = plan.lessons.flatMap((lesson) => lesson.activities ?? []);
  const forStaff = staffAssetKeys(plan);
  plan.assets.forEach((asset, index) => {
    if (required.has(asset.key) || forStaff.has(asset.key)) return;
    const holding = activities.filter((activity) =>
      activity.assetKeys.includes(asset.key),
    );
    const refusing = holding.find(
      (activity) => !activityHolds(activity.kind, asset.kind),
    );
    if (holding.length && !refusing) return;
    warnings.push({
      path: `assets.${index}`,
      message: refusing
        ? `${asset.key} can never be loaded: the ${refusing.kind} activity ${refusing.key} cannot hold a ${asset.kind}`
        : `${asset.key} can never be loaded: no activity holds it`,
    });
  });
  warnings.push(...plannedWorkWarnings(plan));
  return { plan, problems, warnings };
}

/** Whether a plan says anything migration 0295 added a place for. */
export function describesCourse(plan: CurriculumPlan): boolean {
  return (
    plan.courses.some(
      (course) =>
        course.language !== undefined ||
        course.details !== undefined ||
        course.deliveryPlans.some(
          (delivery) =>
            delivery.minutes !== undefined ||
            delivery.sessions.some((session) => session.place !== undefined),
        ),
    ) ||
    plan.lessons.some(
      (lesson) =>
        lesson.required !== undefined ||
        lesson.assessments?.some((item) =>
          item.questions.some((asked) => asked.explanation ?? asked.objectives),
        ),
    )
  );
}

/** The files of a plan that only staff may open. */
export function staffAssetKeys(plan: CurriculumPlan): ReadonlySet<string> {
  return new Set(plan.lessons.flatMap((lesson) => lesson.staffAssetKeys ?? []));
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
 * published. Refused before an import.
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
      [...courseLessons].flatMap((id) => [
        ...(lessons.get(id)!.activities ?? []).flatMap(
          (item) => item.assetKeys,
        ),
        ...(lessons.get(id)!.staffAssetKeys ?? []),
      ]),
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
