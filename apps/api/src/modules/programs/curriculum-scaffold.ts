import { z } from 'zod';
import { deterministicId } from '../../foundation/identity.js';
import { previewCurriculumImport } from './curriculum-import-preview.js';
import { compilePlannedWork } from './curriculum-plan-work.js';
import { validateCurriculumPlan } from './curriculum-plan.js';

/**
 * Compile a private draft proposal against the native author_curriculum shape.
 * The publisher ID must be resolved by the eventual restricted service, not
 * trusted from a package. This function performs no authorization or writes.
 */
export function compileCurriculumScaffold(input: unknown, publisherId: string) {
  const plan = validateCurriculumPlan(input);
  const publisher = z.uuid().parse(publisherId).toLowerCase();
  const preview = previewCurriculumImport(plan);
  const modules = new Map(plan.modules.map((module) => [module.key, module]));
  const lessons = new Map(plan.lessons.map((lesson) => [lesson.key, lesson]));
  const scope = ['curriculum-package/v1', publisher, plan.packageKey];
  const blockers: Array<{ courseKey: string; lessonKey: string }> = [];
  const candidates = plan.courses.map((course) => {
    const courseId = deterministicId([...scope, 'course', course.key]);
    const versionScope = [...scope, course.key, String(plan.revision)];
    const courseVersionId = deterministicId([...versionScope, 'version']);
    const selected = course.lessonKeys ? new Set(course.lessonKeys) : undefined;
    const units = course.moduleKeys.map((moduleKey) => {
      const module = modules.get(moduleKey)!;
      const unitScope = [...versionScope, moduleKey];
      return {
        externalKey: moduleKey,
        id: deterministicId([...unitScope, 'unit']),
        title: module.title,
        lessons: module.lessonKeys
          .filter((lessonKey) => !selected || selected.has(lessonKey))
          .map((lessonKey) => {
            const lesson = lessons.get(lessonKey)!;
            const lessonScope = [...unitScope, lessonKey];
            if (!lesson.activities?.length) {
              blockers.push({ courseKey: course.key, lessonKey });
            }
            return {
              externalKey: lessonKey,
              id: deterministicId([...lessonScope, 'lesson']),
              title: lesson.title,
              objectives: lesson.objectives,
              // Required unless the plan says otherwise.
              required: lesson.required === false ? false : undefined,
              teacherGuide: lesson.teacherGuide,
              facilitatorGuide: lesson.facilitatorGuide,
              plannedAssetKeys: lesson.assetKeys,
              staffAssetKeys: lesson.staffAssetKeys,
              ...compilePlannedWork(scope, lesson),
              activities: (lesson.activities ?? []).map((activity) => ({
                externalKey: activity.key,
                id: deterministicId([...lessonScope, 'activity', activity.key]),
                title: activity.title,
                kind: activity.kind,
                instructions: activity.instructions,
                link: activity.link,
                plannedAssetKeys: activity.assetKeys,
                assetId: null,
                linkId: null,
              })),
            };
          }),
      };
    });
    return {
      externalKey: course.key,
      courseId,
      courseVersionId,
      title: course.title,
      code: `CP-${courseId}`,
      revision: plan.revision,
      plannedAssetKeys: course.assetKeys ?? [],
      deliveryPlans: course.deliveryPlans,
      grading: course.grading,
      language: course.language === 'en' ? undefined : course.language,
      details: course.details,
      itemBank: course.moduleKeys.some((moduleKey) =>
        modules
          .get(moduleKey)!
          .lessonKeys.some(
            (lessonKey) =>
              (!selected || selected.has(lessonKey)) &&
              lessons.get(lessonKey)!.assessments,
          ),
      )
        ? { id: deterministicId([...scope, 'item-bank']), title: plan.title }
        : undefined,
      units,
    };
  });
  const externalRefs = candidates.flatMap((course) => {
    const courseKey = `course/${course.externalKey}`;
    return [
      {
        externalKey: courseKey,
        courseVersionId: course.courseVersionId,
        lessonId: null,
        activityId: null,
      },
      ...course.units.flatMap((unit) =>
        unit.lessons.flatMap((lesson) => {
          const lessonKey = `${courseKey}/module/${unit.externalKey}/lesson/${lesson.externalKey}`;
          return [
            {
              externalKey: lessonKey,
              courseVersionId: null,
              lessonId: lesson.id,
              activityId: null,
            },
            ...lesson.activities.map((activity) => ({
              externalKey: `${lessonKey}/activity/${activity.externalKey}`,
              courseVersionId: null,
              lessonId: null,
              activityId: activity.id,
            })),
          ];
        }),
      ),
    ];
  });
  return {
    packageKey: plan.packageKey,
    revision: plan.revision,
    planDigest: preview.planDigest,
    candidates,
    plannedAssets: plan.assets,
    externalRefs,
    blockers,
    structurallyComplete: blockers.length === 0,
    persisted: false as const,
    publicationAuthorized: false as const,
  };
}
