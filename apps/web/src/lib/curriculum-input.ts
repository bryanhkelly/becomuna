type Activity = { title: string; kind: string; assetId?: string };
type Lesson = { title: string; activities: Activity[] };
type Unit = { title: string; lessons: Lesson[] };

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

export function parseCurriculumUnits(input: string): Unit[] {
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
                kind: requiredText(activity['kind'], label + ' kind'),
                ...(typeof assetId === 'string' ? { assetId } : {}),
              };
            }),
          };
        },
      ),
    };
  });
}
