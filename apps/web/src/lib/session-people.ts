import type { Circle, CirclePerson } from './my-people-presentation.js';
import type { paths } from '@becomuna/sdk';

type FacilitatedSession =
  paths['/api/v1/facilitated-sessions']['get']['responses'][200]['content']['application/json']['items'][number];

const day = 86_400_000;

/** How many days before and after today a session's people are shown. */
export const sessionPeopleDays = 14;

/** Uncancelled sessions near today, nearest first. */
export function nearbySessions(
  sessions: readonly FacilitatedSession[],
  now: number,
): FacilitatedSession[] {
  const distance = (item: FacilitatedSession) =>
    Math.abs(Date.parse(item.startsAt) - now);
  return sessions
    .filter(
      (item) =>
        item.state !== 'cancelled' && distance(item) <= sessionPeopleDays * day,
    )
    .sort((a, b) => distance(a) - distance(b));
}

/**
 * The learners in a facilitator's sessions, one circle for each class. A
 * class the person also teaches already has its own circle.
 */
export function sessionCircles(
  sessions: readonly {
    session: Pick<FacilitatedSession, 'classId' | 'title'>;
    participants: readonly {
      personId: string;
      givenName: string;
      familyName: string;
    }[];
  }[],
  taughtClassIds: ReadonlySet<string>,
): Circle[] {
  const circles = new Map<string, Circle>();
  for (const { session, participants } of sessions) {
    if (taughtClassIds.has(session.classId) || !participants.length) continue;
    const circle = circles.get(session.classId) ?? {
      kind: 'session' as const,
      id: session.classId,
      label: session.title,
      people: [],
    };
    const known = new Set(circle.people.map((person) => person.personId));
    const added: CirclePerson[] = participants
      .filter((person) => !known.has(person.personId))
      .map((person) => ({
        personId: person.personId,
        givenName: person.givenName,
        familyName: person.familyName,
        preferredName: null,
        relationship: 'learner',
        context: null,
        // Facilitators cannot start a private conversation in this role.
        messageClassId: null,
        shared: null,
      }));
    circles.set(session.classId, {
      ...circle,
      people: [...circle.people, ...added],
    });
  }
  return [...circles.values()];
}
