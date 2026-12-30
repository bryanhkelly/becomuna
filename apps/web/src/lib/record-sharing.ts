import type { paths } from '@becomuna/sdk';
import type { ChildClass } from './family.js';
import { futureInstant } from './future-instant.js';

/**
 * Sharing a learner's record with one of a class's teachers for a set time.
 * These helpers only decide what a form offers. The API decides who may share,
 * with whom and for how long.
 */
export type RecordShare =
  paths['/api/v1/learners/{learnerId}/record-shares']['get']['responses'][200]['content']['application/json']['items'][number];
type People =
  paths['/api/v1/me/people']['get']['responses'][200]['content']['application/json'];

/** Class roles the API accepts a share for. */
const teachingRoles = ['teacher', 'instructor', 'grader'];

const longestShare = 366 * 24 * 60 * 60_000;

export interface ShareChoice {
  classEnrollmentId: string;
  granteeId: string;
  value: string;
  label: string;
}

export interface ShareSources {
  learnerId: string;
  /** The learner is the reader, not one of their children. */
  self: boolean;
  people: People | undefined;
  placements: readonly {
    enrollmentId: string;
    classEnrollmentId: string;
    classId: string;
    state: string;
  }[];
  enrollments: readonly { enrollmentId: string; personId: string }[];
  /** A child's classes by name; a learner's own come with their teachers. */
  classes?: readonly ChildClass[];
  shares: readonly RecordShare[];
}

/** The class and teacher pairs that have no share in force. */
export function shareChoices(sources: ShareSources): ShareChoice[] {
  const { learnerId, self, people, classes = [], shares } = sources;
  const own = new Set(
    sources.enrollments
      .filter((item) => item.personId === learnerId)
      .map((item) => item.enrollmentId),
  );
  const placed = new Map(
    sources.placements
      .filter((item) => item.state === 'active' && own.has(item.enrollmentId))
      .map((item) => [item.classId, item.classEnrollmentId]),
  );
  const inForce = new Set(
    shares
      .filter((item) => item.state === 'active')
      .map((item) => `${item.classId}:${item.granteeId}`),
  );
  const choices = new Map<string, ShareChoice>();
  for (const circle of people?.circles ?? []) {
    if (
      self
        ? circle.kind !== 'class'
        : circle.kind !== 'dependent' || circle.id !== learnerId
    )
      continue;
    for (const person of circle.people) {
      if (!teachingRoles.includes(person.relationship)) continue;
      const classId = self ? circle.id : childClassId(person, classes);
      const classEnrollmentId = classId && placed.get(classId);
      if (!classEnrollmentId || inForce.has(`${classId}:${person.personId}`))
        continue;
      const title = self
        ? circle.label
        : classes.find((item) => item.classId === classId)?.title;
      const name = `${person.givenName} ${person.familyName}`;
      const value = `${classEnrollmentId}:${person.personId}`;
      choices.set(value, {
        classEnrollmentId,
        granteeId: person.personId,
        value,
        label: title ? `${name}, ${title}` : name,
      });
    }
  }
  return [...choices.values()].sort((a, b) => a.label.localeCompare(b.label));
}

/** The class a child's teacher teaches them in, when the read names just one. */
function childClassId(
  person: { messageClassId: string | null; context: string | null },
  classes: readonly ChildClass[],
): string | undefined {
  if (person.messageClassId) return person.messageClassId;
  const named = classes.filter(
    (item) => item.current && item.title === person.context,
  );
  return named.length === 1 ? named[0]?.classId : undefined;
}

/** When a share ends, as the API stores it. */
export function shareEnd(value: unknown, now = Date.now()): string {
  const end = futureInstant(value, now);
  if (Date.parse(end) > now + longestShare)
    throw new Error('Choose a time within the next year.');
  return end;
}

/** The same check as a form message. */
export function shareEndProblem(value: unknown): string | undefined {
  try {
    shareEnd(value);
    return undefined;
  } catch (cause) {
    return cause instanceof Error ? cause.message : 'Enter a date and time.';
  }
}
