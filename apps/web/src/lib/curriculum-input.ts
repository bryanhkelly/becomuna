/** The kinds a curriculum can hold. */
export const activityKinds = [
  'reading',
  'video',
  'exercise',
  'discussion',
  'project',
  'practice',
  'other',
] as const;
type ActivityKind = (typeof activityKinds)[number];

/** A kind the database holds; anything else could never have been saved. */
export function activityKind(value: string): ActivityKind {
  const kind = activityKinds.find((known) => known === value);
  if (!kind) throw new Error('Choose what kind of activity it is.');
  return kind;
}

type Activity = {
  title: string;
  kind: ActivityKind;
  assetId?: string;
  fromActivityId?: string;
};
type Lesson = {
  title: string;
  activities: Activity[];
  fromLessonId?: string;
};
export type CurriculumUnit = { title: string; lessons: Lesson[] };

function object(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(label + ' must be an object.');
  }
  return value as Record<string, unknown>;
}

function requiredText(value: unknown, label: string): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(label + ' is required.');
  }
  return value.trim();
}

function nonempty(value: unknown, label: string): unknown[] {
  if (!Array.isArray(value) || !value.length) {
    throw new Error(label + ' must be a nonempty array.');
  }
  return value;
}

/** The lesson or activity of the earlier version this one continues. */
const kept = <K extends string>(value: Record<string, unknown>, key: K) =>
  (typeof value[key] === 'string' ? { [key]: value[key] } : {}) as Partial<
    Record<K, string>
  >;

export function parseCurriculumUnits(input: string): CurriculumUnit[] {
  const parsed: unknown = JSON.parse(input);
  return nonempty(parsed, 'Units').map((value, index) => {
    const label = 'Unit ' + (index + 1);
    const unit = object(value, label);
    return {
      title: requiredText(unit['title'], label + ' title'),
      lessons: nonempty(unit['lessons'], label + ' lessons').map(
        (value, index) => {
          const label = 'Lesson ' + (index + 1);
          const lesson = object(value, label);
          return {
            title: requiredText(lesson['title'], label + ' title'),
            ...kept(lesson, 'fromLessonId'),
            activities: nonempty(
              lesson['activities'],
              label + ' activities',
            ).map((value, index) => {
              const label = 'Activity ' + (index + 1);
              const activity = object(value, label);
              const assetId = activity['assetId'];
              if (
                assetId !== undefined &&
                (typeof assetId !== 'string' ||
                  !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
                    assetId,
                  ))
              ) {
                throw new Error(label + ' asset reference must be a UUID.');
              }
              return {
                title: requiredText(activity['title'], label + ' title'),
                kind: activityKind(
                  requiredText(activity['kind'], label + ' kind'),
                ),
                ...(typeof assetId === 'string' ? { assetId } : {}),
                ...kept(activity, 'fromActivityId'),
              };
            }),
          };
        },
      ),
    };
  });
}

/** What the next version starts with: everything, tied to what it was. */
export const startingUnits = (
  units: readonly {
    title: string;
    lessons: readonly {
      lessonId: string;
      title: string;
      activities: readonly {
        activityId: string;
        title: string;
        kind: string;
      }[];
    }[];
  }[],
): CurriculumUnit[] =>
  units.map((unit) => ({
    title: unit.title,
    lessons: unit.lessons.map(({ lessonId, title, activities }) => ({
      fromLessonId: lessonId,
      title,
      activities: activities.map(({ activityId, title, kind }) => ({
        fromActivityId: activityId,
        title,
        kind: activityKind(kind),
      })),
    })),
  }));
