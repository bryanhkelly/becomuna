/**
 * Student support referrals, support plans and their actions: state labels,
 * the transitions the server accepts, and the next step for each state.
 * The server remains authoritative; these only decide what to offer.
 */
export type StatusTone =
  'neutral' | 'info' | 'attention' | 'success' | 'danger';

export type ReferralState =
  'open' | 'accepted' | 'declined' | 'in_progress' | 'completed' | 'closed';
export type PlanState = 'active' | 'completed' | 'closed';
export type ActionState = 'pending' | 'in_progress' | 'completed' | 'cancelled';

export interface Transition<S extends string> {
  next: S;
  label: string;
  destructive?: boolean;
}

const labels: Record<string, string> = {
  open: 'Open',
  accepted: 'Accepted',
  declined: 'Declined',
  in_progress: 'In progress',
  completed: 'Completed',
  closed: 'Closed',
  active: 'Active',
  pending: 'Pending',
  cancelled: 'Cancelled',
};

/** The product label for any referral, plan or action state. */
export function supportStateLabel(state: string): string {
  return labels[state] ?? state.replaceAll('_', ' ');
}

export function supportStateTone(state: string): StatusTone {
  switch (state) {
    case 'open':
    case 'pending':
      return 'attention';
    case 'accepted':
    case 'in_progress':
    case 'active':
      return 'info';
    case 'completed':
      return 'success';
    case 'declined':
    case 'cancelled':
      return 'danger';
    default:
      return 'neutral';
  }
}

/**
 * Referral transitions that need no other record. Starting support
 * (accepted to in progress) links a support plan and is offered separately.
 */
export function referralTransitions(
  state: ReferralState,
): Transition<ReferralState>[] {
  switch (state) {
    case 'open':
      return [
        { next: 'accepted', label: 'Accept referral' },
        { next: 'declined', label: 'Decline referral', destructive: true },
      ];
    case 'in_progress':
      return [{ next: 'completed', label: 'Mark referral completed' }];
    case 'completed':
    case 'declined':
      return [{ next: 'closed', label: 'Close referral' }];
    default:
      return [];
  }
}

/** Why a referral cannot be marked completed yet, if it cannot. */
export function referralCompletionBlocked(
  planState: string | undefined,
): string | undefined {
  return planState === 'completed' || planState === 'closed'
    ? undefined
    : 'Complete the linked support plan before completing the referral.';
}

/** The next step for whoever holds the referral, as CAN OS states it. */
export function referralNextStep(
  state: ReferralState,
  planState?: string,
): string {
  switch (state) {
    case 'open':
      return 'Accept the referral or decline it.';
    case 'accepted':
      return 'Start support with a support plan for this learner.';
    case 'in_progress':
      return planState === 'completed' || planState === 'closed'
        ? 'The support plan is complete. Mark the referral completed.'
        : 'Record and finish the support plan actions, then complete the plan.';
    case 'completed':
    case 'declined':
      return 'Close the referral.';
    case 'closed':
      return 'No further action. This referral is closed.';
  }
}

export function actionTransitions(
  state: ActionState,
): Transition<ActionState>[] {
  switch (state) {
    case 'pending':
      return [
        { next: 'in_progress', label: 'Start action' },
        { next: 'cancelled', label: 'Cancel action', destructive: true },
      ];
    case 'in_progress':
      return [
        { next: 'completed', label: 'Complete action' },
        { next: 'cancelled', label: 'Cancel action', destructive: true },
      ];
    default:
      return [];
  }
}

/**
 * The plan's next transition, and why it is not yet available. Completing a
 * plan needs a complete action list with at least one completed action and
 * none still pending or in progress.
 */
export function planTransition(
  state: PlanState,
  actions: { complete: boolean; states: readonly ActionState[] },
): (Transition<PlanState> & { blocked?: string }) | undefined {
  if (state === 'completed') return { next: 'closed', label: 'Close plan' };
  if (state !== 'active') return undefined;
  const open = actions.states.some(
    (item) => item === 'pending' || item === 'in_progress',
  );
  const blocked = !actions.complete
    ? 'All actions must be loaded before the plan can be completed.'
    : open
      ? 'Complete or cancel every open action before completing the plan.'
      : !actions.states.includes('completed')
        ? 'Complete at least one action before completing the plan.'
        : undefined;
  return {
    next: 'completed',
    label: 'Complete plan',
    ...(blocked ? { blocked } : {}),
  };
}

const goalLabels: Record<string, string> = {
  focus: 'Focus area',
  goal: 'Goal',
  strategy: 'Strategy',
  proposedReviewAt: 'Proposed review',
};

/** A plan's goals as labelled facts. Review dates use the caller's formatter. */
export function planGoalFacts(
  goals: Record<string, unknown>,
  formatInstant: (value: string) => string,
): { id: string; label: string; value: string }[] {
  return Object.entries(goals).map(([key, value]) => ({
    id: key,
    label: goalLabels[key] ?? key,
    value:
      key === 'proposedReviewAt' && typeof value === 'string'
        ? formatInstant(value)
        : typeof value === 'string' || typeof value === 'number'
          ? String(value)
          : JSON.stringify(value),
  }));
}

/** A plan's one-line name: its goal, else its focus area. */
export function planTitle(goals: Record<string, unknown>): string {
  const goal = goals['goal'] ?? goals['focus'];
  return typeof goal === 'string' && goal.trim() ? goal.trim() : 'Support plan';
}

/** The support caseload, a view of Student services. */
export const supportCaseloadPath = '/student-services?section=support';

/** The learner's support, opened at one plan when given. */
export function learnerSupportPath(personId: string, planId?: string): string {
  const query = new URLSearchParams({ section: 'support', person: personId });
  if (planId) query.set('plan', planId);
  return `/student-services?${query.toString()}`;
}

export function canManageSupport(capabilities: readonly string[]): boolean {
  return capabilities.includes('write_student_support');
}

export function canReadSupport(capabilities: readonly string[]): boolean {
  return (
    capabilities.includes('read_student_support') ||
    canManageSupport(capabilities)
  );
}
