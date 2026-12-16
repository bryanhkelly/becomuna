// Local display inspection only. The canonical Programs validator, native
// compiler and scoped transaction remain the authority for ingestion.
export const curriculumManifestMaximumBytes = 8_000_000;

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Select a curriculum plan JSON object.');
  }
  return value as Record<string, unknown>;
}

function records(value: unknown, label: string): unknown[] {
  if (!Array.isArray(value)) {
    throw new Error(`Missing ${label} inventory.`);
  }
  return value;
}

export function inspectCurriculumManifest(text: string) {
  const parsed: unknown = JSON.parse(text);
  const plan = object(parsed);
  if (plan['schemaVersion'] !== 'curriculum-plan/v1') {
    throw new Error('Select a curriculum-plan/v1 JSON file.');
  }
  const title = plan['title'];
  const packageKey = plan['packageKey'];
  const revision = plan['revision'];
  if (
    typeof title !== 'string' ||
    !title.trim() ||
    typeof packageKey !== 'string' ||
    !packageKey.trim() ||
    typeof revision !== 'number' ||
    !Number.isSafeInteger(revision) ||
    revision < 1
  ) {
    throw new Error('The plan is missing a title, package key or revision.');
  }
  const courses = records(plan['courses'], 'course').map((entry) => {
    const course = object(entry);
    if (typeof course['title'] !== 'string' || !course['title'].trim()) {
      throw new Error('A course is missing its title.');
    }
    const deliveries = records(course['deliveryPlans'], 'delivery plan');
    return {
      title: course['title'],
      sessions: deliveries.reduce<number>(
        (count, delivery) =>
          count + records(object(delivery)['sessions'], 'session').length,
        0,
      ),
    };
  });
  return {
    title,
    packageKey,
    revision,
    courses,
    moduleCount: records(plan['modules'], 'module').length,
    lessonCount: records(plan['lessons'], 'lesson').length,
    assetCount: records(plan['assets'], 'asset').length,
    sessionCount: courses.reduce((count, course) => count + course.sessions, 0),
  };
}
