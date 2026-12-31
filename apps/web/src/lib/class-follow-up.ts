import type { paths } from '@becomuna/sdk';
import { iterateCollection } from '@becomuna/sdk';
import { unwrap } from './api.js';
import { formatDate, formatDateTime } from './format.js';
import { useOptionalSdkQuery } from './query.js';
import { useScopedSdk } from './use-scoped-sdk.js';

type Progress =
  paths['/api/v1/classes/{classId}/learner-progress']['get']['responses'][200]['content']['application/json'];
export type LearnerProgress = Progress['items'][number];
export type Adjustment = LearnerProgress['adjustments'][number];
export type FollowUpKind =
  paths['/api/v1/classes/{classId}/learners/{classEnrollmentId}/follow-ups']['get']['responses'][200]['content']['application/json']['items'][number]['kind'];

export const adjustmentNames: Record<Adjustment, string> = {
  quiet_space: 'A quiet space',
  breaks: 'Breaks',
  read_aloud: 'Text read aloud',
  large_print: 'Large print',
  captions: 'Captions',
  written_instructions: 'Instructions in writing',
  shared_notes: 'Notes from class',
  spoken_answers: 'Spoken answers',
  assistive_technology: 'Assistive technology',
};

export const followUpKinds: Record<FollowUpKind, string> = {
  message: 'Message',
  call: 'Phone call',
  conversation: 'Talked in person',
  meeting: 'Meeting',
  note: 'Note',
};

/** What a teacher reads next to work a learner still hands in. */
export const openWorkNames: Partial<
  Record<LearnerProgress['openWork'][number]['need'], string>
> = {
  past_due: 'Late',
  missing: 'Late',
  returned: 'Returned to revise',
  reopened: 'Open again',
};

export const learnerProgressKey = (scope: string, classId: string) =>
  `${scope}:staff-class:${classId}:learner-progress`;

/** How the learners of a class are doing, for its own teachers. */
export function useClassLearnerProgress(classId: string, enabled: boolean) {
  const { client, headers, scopeKey } = useScopedSdk();
  return useOptionalSdkQuery(
    enabled,
    learnerProgressKey(scopeKey, classId),
    (signal) =>
      iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/classes/{classId}/learner-progress', {
              headers,
              signal,
              params: {
                path: { classId },
                query: { limit: 50, ...(cursor ? { cursor } : {}) },
              },
            }),
          ),
        { maxPages: 4, signal },
      ),
  );
}

export const learnerName = (
  learner: Pick<LearnerProgress, 'givenName' | 'familyName'>,
) => `${learner.givenName} ${learner.familyName}`;

const counted = (count: number, one: string, many = `${one}s`) =>
  `${count} ${count === 1 ? one : many}`;

const quietDays = 14;

/** Why a learner may need their teacher now, the most pressing first. */
export function attentionReasons(
  learner: LearnerProgress,
  now = Date.now(),
): string[] {
  const reasons: string[] = [];
  if (learner.checkDue && learner.checkOn) {
    reasons.push(`Look again since ${formatDate(learner.checkOn)}`);
  }
  if (learner.overdueCount > 0) {
    reasons.push(`${counted(learner.overdueCount, 'assignment')} overdue`);
  }
  if (learner.recordedSessions && (learner.missedSessions ?? 0) >= 2) {
    reasons.push(
      `Missed ${learner.missedSessions} of ${learner.recordedSessions} sessions`,
    );
  }
  // Without the learner's record nobody can tell that they did nothing.
  if (learner.activityCount !== null) {
    const since = learner.lastActiveAt ?? learner.startsAt;
    const days = Math.floor((now - Date.parse(since)) / 86_400_000);
    if (days >= quietDays) reasons.push(`Nothing for ${days} days`);
  }
  return reasons;
}

/** Learners who may need their teacher first, then by family name. */
export function byAttention(
  learners: readonly LearnerProgress[],
  now = Date.now(),
): LearnerProgress[] {
  const weight = (learner: LearnerProgress) =>
    (learner.checkDue ? 1000 : 0) +
    learner.overdueCount * 10 +
    attentionReasons(learner, now).length;
  return [...learners].sort(
    (a, b) =>
      weight(b) - weight(a) ||
      a.familyName.localeCompare(b.familyName) ||
      a.givenName.localeCompare(b.givenName),
  );
}

/** Where a learner can start to catch up, in the order to do it. */
export function catchUpSteps(learner: LearnerProgress): string[] {
  const steps: string[] = [];
  const session = learner.missed[0];
  if (session) {
    steps.push(
      `Go over what we did on ${formatDate(session.startsAt)}${session.title ? ` in ${session.title}` : ''}`,
    );
  }
  for (const work of learner.openWork) {
    if (work.overdue) steps.push(`Finish ${work.title}, which is late`);
  }
  const next = learner.nextActivity;
  if (next) steps.push(`Go on with ${next.title} in ${next.lessonTitle}`);
  const due = learner.openWork.find((work) => !work.overdue);
  if (due) {
    steps.push(
      `Hand in ${due.title}${due.dueAt ? ` by ${formatDateTime(due.dueAt)}` : ''}`,
    );
  }
  return steps;
}

/** A first draft a teacher changes before they send it. */
export function catchUpMessage(learner: LearnerProgress): string {
  const steps = catchUpSteps(learner);
  return [
    `Hi ${learner.givenName},`,
    '',
    ...(steps.length
      ? [
          'Here is a good way to catch up:',
          ...steps.map((step, place) => `${place + 1}. ${step}`),
        ]
      : ['I wanted to ask how the class is going for you.']),
    '',
    'Is there anything I can help with?',
  ].join('\n');
}

/** What a teacher does differently for a learner, in one line. */
export function adjustmentText(
  learner: Pick<LearnerProgress, 'extraDays' | 'adjustments'>,
): string {
  return [
    ...(learner.extraDays ? [counted(learner.extraDays, 'extra day')] : []),
    ...learner.adjustments.map((name) => adjustmentNames[name]),
  ].join(', ');
}
