import type { StatusTone } from './person-record.js';

/**
 * One set of words for anything a person asks for and someone else decides:
 * applications, course changes, permissions, launch and curriculum approvals.
 * Codes stay as the server names them; only what people read is shared.
 */
export interface RequestStatus {
  label: string;
  tone: StatusTone;
}

const waiting: RequestStatus = {
  label: 'Waiting for a decision',
  tone: 'attention',
};
const reviewing: RequestStatus = { label: 'Being reviewed', tone: 'info' };
const changes: RequestStatus = {
  label: 'Changes asked for',
  tone: 'attention',
};
const approved: RequestStatus = { label: 'Approved', tone: 'success' };
const declined: RequestStatus = { label: 'Declined', tone: 'danger' };
const withdrawn: RequestStatus = { label: 'Withdrawn', tone: 'neutral' };

const statuses: Record<string, RequestStatus> = {
  draft: { label: 'Draft', tone: 'neutral' },
  open: waiting,
  requested: waiting,
  submitted: waiting,
  pending: waiting,
  pending_approval: waiting,
  under_review: reviewing,
  in_review: reviewing,
  returned: changes,
  changes_requested: changes,
  revision_requested: changes,
  approve: approved,
  approved,
  accepted: { label: 'Accepted', tone: 'success' },
  decline: declined,
  declined,
  deny: declined,
  denied: declined,
  reject: declined,
  rejected: declined,
  decided: { label: 'Decided', tone: 'info' },
  admit: { label: 'Admitted', tone: 'success' },
  waitlist: { label: 'On the waitlist', tone: 'attention' },
  defer: { label: 'Decision postponed', tone: 'attention' },
  withdrawn,
  revoked: { label: 'Approval withdrawn', tone: 'neutral' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
  superseded: { label: 'Replaced', tone: 'neutral' },
  completed: { label: 'Done', tone: 'success' },
  expired: { label: 'Expired', tone: 'neutral' },
};

/** The shared words for a request's state or decision. */
export function requestStatus(state: string | null | undefined): RequestStatus {
  if (!state) return { label: 'Not decided', tone: 'neutral' };
  const known = statuses[state];
  if (known) return known;
  const text = state.replaceAll('_', ' ');
  return { label: text.charAt(0).toUpperCase() + text.slice(1), tone: 'info' };
}

/** What happens next with a class change, for the family and the school. */
export function courseChangeNextStep(item: {
  state: string;
  guardianState: string;
}): string | null {
  if (item.state === 'approved') return 'The class change is made.';
  if (item.state === 'declined' || item.state === 'cancelled')
    return 'Nothing changes. A new request can be sent.';
  if (item.state !== 'open') return null;
  return item.guardianState === 'pending'
    ? 'A parent or guardian answers first, then the school decides.'
    : 'The school decides.';
}

const transferStates: Record<string, RequestStatus & { next: string }> = {
  open: {
    label: 'Waiting for the school',
    tone: 'attention',
    next: 'The school sends the records to the new school.',
  },
  handoff: {
    label: 'Being sent',
    tone: 'info',
    next: 'The school records how the new school received them.',
  },
  completed: {
    label: 'Sent',
    tone: 'success',
    next: 'Nothing more is needed.',
  },
};

/** Where a request to send records to another school stands. */
export function transferStatus(
  state: string,
): RequestStatus & { next?: string } {
  return transferStates[state] ?? requestStatus(state);
}

/** What the person deciding can press. Ask for changes only where the command
 * can send a request back. */
export const decisionLabels = {
  approve: 'Approve',
  changes: 'Ask for changes',
  decline: 'Decline',
} as const;
