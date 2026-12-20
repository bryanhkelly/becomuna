import type { paths } from '@becomuna/sdk';
import type { StatusTone } from './person-record.js';

/**
 * Enrollment lifecycle history and the program enrollments a learner or
 * guardian reaches through class placements. Presentation only.
 */

type Json<
  P extends keyof paths,
  M extends 'get' | 'post',
> = paths[P][M] extends {
  responses: { 200: { content: { 'application/json': infer T } } };
}
  ? T
  : never;

export type ProgramLifecycleEvent = Json<
  '/api/v1/enrollments/{enrollmentId}/lifecycle-events',
  'get'
>['items'][number];
export type ClassLifecycleEvent = Json<
  '/api/v1/class-enrollments/{classEnrollmentId}/lifecycle-events',
  'get'
>['items'][number];

const lifecycleLabels: Record<ProgramLifecycleEvent['state'], string> = {
  pending: 'Pending',
  active: 'Active',
  withdrawn: 'Withdrawn',
  transferred: 'Transferred',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

const lifecycleTones: Record<ProgramLifecycleEvent['state'], StatusTone> = {
  pending: 'attention',
  active: 'success',
  withdrawn: 'neutral',
  transferred: 'neutral',
  completed: 'success',
  cancelled: 'neutral',
};

export interface LifecycleEntry {
  id: string;
  title: string;
  occurredAt: string;
  status: string;
  tone: StatusTone;
}

/** Recorded lifecycle events, newest first, as the server returned them. */
export function lifecycleEntries(
  events: readonly (ProgramLifecycleEvent | ClassLifecycleEvent)[],
  noun: 'Enrollment' | 'Class placement',
): LifecycleEntry[] {
  return [...events]
    .sort(
      (a, b) =>
        b.recordedAt.localeCompare(a.recordedAt) || b.revision - a.revision,
    )
    .map((event) => ({
      id: event.eventId,
      title:
        event.eventKind === 'created'
          ? `${noun} created`
          : event.eventKind === 'baseline'
            ? `${noun} recorded`
            : `${noun} changed to ${lifecycleLabels[event.state].toLowerCase()}`,
      occurredAt: event.recordedAt,
      status: lifecycleLabels[event.state],
      tone: lifecycleTones[event.state],
    }));
}

export interface ProgramEnrollmentGroup {
  enrollmentId: string;
  deploymentId: string;
  placements: {
    classEnrollmentId: string;
    classId: string;
    classTitle: string;
  }[];
}

/**
 * Program enrollments from the actor's class placements. Learners and
 * guardians reach their program enrollments only through their placements.
 */
export function programEnrollmentGroups(
  placements: readonly {
    enrollmentId: string;
    deploymentId: string;
    classEnrollmentId: string;
    classId: string;
  }[],
  classTitles: ReadonlyMap<string, string>,
): ProgramEnrollmentGroup[] {
  const groups = new Map<string, ProgramEnrollmentGroup>();
  for (const item of placements) {
    const group = groups.get(item.enrollmentId) ?? {
      enrollmentId: item.enrollmentId,
      deploymentId: item.deploymentId,
      placements: [],
    };
    group.placements.push({
      classEnrollmentId: item.classEnrollmentId,
      classId: item.classId,
      classTitle: classTitles.get(item.classId) ?? 'Class',
    });
    groups.set(item.enrollmentId, group);
  }
  return [...groups.values()];
}
