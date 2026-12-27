import type { paths } from '@becomuna/sdk';

type ClassCompletion =
  paths['/api/v1/classes/{classId}/completion']['get']['responses'][200]['content']['application/json'];
export type CompletionPolicy = NonNullable<ClassCompletion['policy']>;
export type CompletionLearner =
  paths['/api/v1/classes/{classId}/completion-learners']['get']['responses'][200]['content']['application/json']['items'][number];

/** What a policy asks of a learner, in the words the page uses. */
export function completionPolicySummary(policy: CompletionPolicy) {
  const needs = [
    ...(policy.requiresCourseCompletion ? ['every course activity'] : []),
    ...(policy.minimumVerifiedMinutes === null
      ? []
      : [`${policy.minimumVerifiedMinutes} verified minutes`]),
    ...(policy.requiresFinalGrade ? ['a final grade'] : []),
  ];
  return needs.length ? `Needs ${needs.join(', ')}` : 'No evidence required';
}

/** What this learner still lacks; empty when nothing is missing. */
export function missingEvidence(
  learner: CompletionLearner,
  policy: CompletionPolicy,
) {
  const evidence = learner.evidence;
  if (!evidence) return [];
  return evidence.missing.map((item) =>
    item === 'activities'
      ? evidence.activityCount === 0
        ? 'the class has no course activities'
        : `${evidence.completedActivityCount} of ${evidence.activityCount} activities done`
      : item === 'verified_time'
        ? `${Math.floor(Number(evidence.verifiedMinutes))} of ${policy.minimumVerifiedMinutes ?? 0} verified minutes`
        : 'no final grade',
  );
}

/** Publishing a policy under a name in use makes its next revision. */
export function nextPolicyRevision(
  policies: readonly Pick<CompletionPolicy, 'code' | 'revision'>[],
  code: string,
) {
  return (
    Math.max(
      0,
      ...policies
        .filter((policy) => policy.code === code)
        .map((policy) => policy.revision),
    ) + 1
  );
}
