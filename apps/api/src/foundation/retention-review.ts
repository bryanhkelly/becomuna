/** Retention review contract only. No decision here authorizes destruction,
 * overrides a hold, or supplies a statutory retention period.
 */
export interface RetentionReviewFacts {
  policyVersion: string | null;
  triggerAt: number | null;
  reviewDueAt: number | null;
  holds: 'clear' | 'active' | 'unknown';
  dependencies: 'clear' | 'unresolved' | 'unknown';
}

export type RetentionReviewState =
  | 'policy_missing'
  | 'unconfirmed'
  | 'hold_blocked'
  | 'dependency_blocked'
  | 'retain'
  | 'review_due';

/** Resolve already-authorized, policy-pinned facts at an explicit time.
 * Even review_due requires independent disposition approval and evidence.
 */
export function projectRetentionReview(
  facts: Readonly<RetentionReviewFacts>,
  evaluatedAt: number,
): RetentionReviewState {
  if (facts.holds === 'active') return 'hold_blocked';
  if (facts.holds !== 'clear') return 'unconfirmed';
  if (!facts.policyVersion?.trim()) return 'policy_missing';
  const trigger = facts.triggerAt;
  const due = facts.reviewDueAt;
  if (
    trigger === null ||
    due === null ||
    ![trigger, due, evaluatedAt].every(Number.isSafeInteger) ||
    trigger > evaluatedAt ||
    due < trigger
  ) {
    return 'unconfirmed';
  }
  if (facts.dependencies === 'unresolved') return 'dependency_blocked';
  if (facts.dependencies !== 'clear') return 'unconfirmed';
  return evaluatedAt < due ? 'retain' : 'review_due';
}
