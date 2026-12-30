export type GradePoint = { grade: string; points?: string };

const NUMBER = /^\d{1,3}(\.\d{1,3})?$/;

/** One grade on each line, as staff type them. */
export function formatGradePoints(
  items: readonly { grade: string; points: string | null }[],
): string {
  return items
    .map(({ grade, points }) =>
      points === null ? grade : `${grade}, ${points}`,
    )
    .join('\n');
}

/**
 * Reads "A, 4" as four points and a line without a number, such as "P", as a
 * grade left out of the average. Says what is wrong with the first bad line.
 */
export function parseGradePoints(
  text: string,
): { items: GradePoint[] } | { error: string } {
  const items: GradePoint[] = [];
  const seen = new Set<string>();
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const comma = line.search(/[,\t]/);
    const grade = (comma < 0 ? line : line.slice(0, comma)).trim();
    const points = comma < 0 ? undefined : line.slice(comma + 1).trim();
    if (!grade || grade.length > 40)
      return { error: `Give "${line.slice(0, 60)}" a grade.` };
    if (points !== undefined && (!NUMBER.test(points) || Number(points) > 100))
      return { error: `Use a number of points up to 100 for ${grade}.` };
    if (seen.has(grade.toLowerCase()))
      return { error: `${grade} is listed twice.` };
    seen.add(grade.toLowerCase());
    items.push({ grade, ...(points === undefined ? {} : { points }) });
  }
  if (!items.some((item) => item.points !== undefined))
    return { error: 'Give at least one grade its points, such as "A, 4".' };
  return items.length > 40 ? { error: 'List up to 40 grades.' } : { items };
}

export const standingLabels = {
  good: 'Good standing',
  warning: 'Academic warning',
  probation: 'Academic probation',
  suspension: 'Academic suspension',
  dismissal: 'Academic dismissal',
} as const;

export type AcademicStanding = keyof typeof standingLabels;

export const standingOptions = Object.entries(standingLabels).map(
  ([value, label]) => ({ value: value as AcademicStanding, label }),
);

export const repeatLabels = {
  latest: 'The latest attempt counts',
  highest: 'The highest grade counts',
  all: 'Every attempt counts',
} as const;

export const repeatOptions = Object.entries(repeatLabels).map(
  ([value, label]) => ({ value: value as keyof typeof repeatLabels, label }),
);

/** How one class counted, in the words students and staff read. */
export function classTreatment(item: {
  treatment:
    'counted' | 'repeated' | 'not_counted' | 'needs_credits' | 'needs_points';
  credits: string | null;
  points: string | null;
}): string {
  switch (item.treatment) {
    case 'counted':
      return `${item.points ?? ''} points, ${item.credits ?? ''} credits`;
    case 'repeated':
      return 'Repeated, so only counted in its own term';
    case 'not_counted':
      return 'Not counted';
    case 'needs_credits':
      return 'Not counted yet. The class has no credits set';
    case 'needs_points':
      return 'Not counted yet. The grade has no points set';
  }
}
