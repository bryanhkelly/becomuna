import { momentOfInput } from './calendar-time.js';
import { readableCode } from './person-record.js';
import { requestStatus, type RequestStatus } from './request-status.js';

/** Admission application, review item and offer rules as the canonical SQL
 * enforces them. The web offers only what the server would accept; the
 * server remains authoritative and re-checks every command. */

export type ConditionState =
  'open' | 'satisfied' | 'waived' | 'expired' | 'cancelled';

/** Applications a registrar still has to decide. */
export function awaitingReview<T extends { state: string; decision?: unknown }>(
  items: readonly T[],
) {
  return items.filter(
    (item) =>
      ['submitted', 'under_review'].includes(item.state) && !item.decision,
  );
}

const openApplicationStates = ['draft', 'submitted', 'under_review'];
const reviewableStates = ['submitted', 'under_review', 'decided'];

/** Offers, conditions and information requests, which the applicant answers. */
const answered: Record<string, RequestStatus> = {
  pending: { label: 'Waiting for a reply', tone: 'attention' },
  accepted: { label: 'Accepted', tone: 'success' },
  declined: { label: 'Declined', tone: 'neutral' },
  revoked: { label: 'Withdrawn', tone: 'neutral' },
  open: { label: 'Open', tone: 'attention' },
  satisfied: { label: 'Met', tone: 'success' },
  waived: { label: 'Not needed', tone: 'neutral' },
  recorded: { label: 'Recorded', tone: 'info' },
};

/** Applications use the shared request words; what the applicant answers, such
 * as an offer, has its own. */
export function admissionStatus(
  state: string | null | undefined,
): RequestStatus {
  if (!state) return { label: 'Not recorded', tone: 'neutral' };
  return answered[state] ?? requestStatus(state);
}

/** Staff review commands available for an application state. */
export function staffReviewActions(state: string) {
  return {
    startReview: state === 'submitted',
    requestInformation: state === 'under_review',
    recordNote: reviewableStates.includes(state),
    decide: reviewableStates.includes(state),
  };
}

/** Applicant commands available for an application state. */
export function applicantActions(state: string) {
  return {
    submitDraft: state === 'draft',
    withdraw: openApplicationStates.includes(state),
  };
}

export function isOpenApplication(state: string): boolean {
  return openApplicationStates.includes(state);
}

/** Only an open information request can be cancelled. */
export function canCancelReviewItem(item: {
  itemKind: string;
  state: string;
}): boolean {
  return item.itemKind === 'information_request' && item.state === 'open';
}

/** Staff may close an open condition of a pending offer in any way; the
 * applicant or their representative may only report it satisfied. */
export function conditionTransitions(
  condition: { state: string },
  offerState: string | null | undefined,
  staff: boolean,
): readonly ConditionState[] {
  if (condition.state !== 'open' || offerState !== 'pending') return [];
  return staff
    ? ['satisfied', 'waived', 'expired', 'cancelled']
    : ['satisfied'];
}

const transitionLabels: Record<ConditionState, string> = {
  open: 'Reopen',
  satisfied: 'Mark condition met',
  waived: 'Waive condition',
  expired: 'Mark condition expired',
  cancelled: 'Cancel condition',
};

export function conditionTransitionLabel(next: ConditionState): string {
  return transitionLabels[next];
}

/** Staff may change a pending offer's expiry or add conditions to it. */
export function offerEditable(offerState: string | null | undefined): boolean {
  return offerState === 'pending';
}

/**
 * The applicant may respond to a pending, unexpired offer; acceptance also
 * needs every condition closed. Conditions must have loaded completely.
 */
export function offerResponse(input: {
  offerState: string | null | undefined;
  expiresAt: string | null | undefined;
  now: number;
  conditions: readonly { state: string }[] | undefined;
  conditionsComplete: boolean;
}): { canAccept: boolean; canDecline: boolean; reason: string | null } {
  if (input.offerState !== 'pending')
    return { canAccept: false, canDecline: false, reason: null };
  if (input.expiresAt && Date.parse(input.expiresAt) <= input.now)
    return {
      canAccept: false,
      canDecline: false,
      reason:
        'This offer has expired. Contact admissions about next steps; an expired offer cannot be accepted.',
    };
  if (!input.conditions || !input.conditionsComplete)
    return {
      canAccept: false,
      canDecline: true,
      reason: 'Offer conditions could not be confirmed.',
    };
  const open = input.conditions.filter((item) => item.state === 'open');
  return open.length
    ? {
        canAccept: false,
        canDecline: true,
        reason: `${String(open.length)} offer ${open.length === 1 ? 'condition is' : 'conditions are'} still open. The offer can be accepted once every condition is met or waived.`,
      }
    : { canAccept: true, canDecline: true, reason: null };
}

/**
 * The idempotency key for an applicant's application to one opportunity.
 * Saving a draft and submitting it must reuse the same key, because the
 * server derives the application from it. `generation` counts the person's
 * earlier closed applications, so a later application is a new record.
 */
export function applicationKey(
  deploymentId: string,
  personId: string,
  applications: readonly { state: string }[],
): string {
  const generation = applications.filter(
    (item) => !isOpenApplication(item.state),
  ).length;
  return `application.${deploymentId}.${personId}.${String(generation)}`;
}

/** A future instant from a local date-time input, or an error message. */
export function futureInstant(
  value: string,
  now: number,
): { instant: string } | { error: string } {
  const time = momentOfInput(value);
  if (!time) return { error: 'Choose a valid date and time.' };
  if (time.getTime() <= now) return { error: 'Choose a future date and time.' };
  return { instant: time.toISOString() };
}

const audienceLabels: Record<string, string> = {
  applicant: 'Shared with applicant',
  registrar_internal: 'Registrar only',
};

export function reviewItemKind(item: {
  itemKind: string;
  audience: string;
}): string {
  return item.itemKind === 'information_request'
    ? 'Information request'
    : `Review note · ${audienceLabels[item.audience] ?? readableCode(item.audience)}`;
}

/** The applicant's next step, in the wording the family journey uses. */
export function applicantNextStep(
  application: {
    state: string;
    decision: string | null;
    offerState: string | null;
  },
  submissionOpen = true,
): string {
  const { state, decision, offerState } = application;
  if (state === 'draft' && !submissionOpen)
    return 'You have not sent this application, and applications are not open now.';
  if (state === 'draft')
    return 'Your application is a draft. Answer any request from the school below, then submit it.';
  if (state === 'submitted')
    return 'Your application is submitted. The school will review it and let you know of any request or decision.';
  if (state === 'under_review')
    return 'The school is reviewing your application. Watch for requests below.';
  if (state === 'withdrawn')
    return 'Application withdrawn. Contact admissions if your plans change.';
  if (offerState === 'pending')
    return 'An offer is ready for your decision. Review the details below and accept or decline before the deadline.';
  if (offerState === 'accepted')
    return 'Your offer is accepted. Register for a Class of this opportunity to take your place; acceptance alone is not a Class enrollment.';
  if (offerState === 'declined')
    return 'You declined this offer. Contact admissions if your plans change.';
  if (offerState === 'expired')
    return 'The offer has expired. Contact admissions about next steps; an expired offer cannot be accepted.';
  if (decision === 'waitlist')
    return 'Your application is on the waitlist. Contact the school about availability; there is no offer to accept right now.';
  if (decision === 'defer')
    return 'The school deferred its decision. It will contact you about next steps.';
  if (decision === 'deny')
    return 'The school declined this application. Contact admissions with any questions.';
  return 'Your school will notify you when a decision is available.';
}
