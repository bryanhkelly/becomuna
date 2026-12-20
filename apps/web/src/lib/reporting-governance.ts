import { formText } from './operation-draft.js';

/** Names people see for canonical metric codes, as on the executive scorecard. */
const metricLabels: Record<string, string> = {
  unique_enrolled_learners: 'Unique enrolled learners',
  verified_minutes: 'Verified learning minutes',
  completion_decisions: 'Completion decisions',
  sessions_ended: 'Delivered sessions',
  sites_created_still_active: 'New sites still active',
  funding_reconciled_receipts: 'Reconciled funding receipts',
};

export function metricLabel(code: string) {
  return metricLabels[code] ?? code.replaceAll('_', ' ');
}

/** The organization permissions each reporting governance command requires. */
export interface ReportingAuthority {
  capture: boolean;
  prepare: boolean;
  review: boolean;
  readStatus: boolean;
  revoke: boolean;
  coveragePrepare: boolean;
  coverageReview: boolean;
}

export function reportingAuthority(
  capabilities: readonly string[],
): ReportingAuthority {
  const has = (code: string) => capabilities.includes(code);
  return {
    capture: has('reporting_capture'),
    prepare: has('reporting_prepare'),
    review: has('reporting_review'),
    readStatus: has('reporting_read_status'),
    revoke: has('reporting_revoke'),
    coveragePrepare: has('reporting_coverage_prepare'),
    coverageReview: has('reporting_coverage_review'),
  };
}

export function anyReportingAuthority(authority: ReportingAuthority) {
  return Object.values(authority).some(Boolean);
}

/** The same wording the executive scorecard uses for governance states. */
export const reviewStateLabels: Record<string, string> = {
  not_captured: 'Not captured',
  not_prepared: 'Review not prepared',
  awaiting_review: 'Awaiting review',
  coverage_required: 'Coverage evidence required',
  approved_internal_only: 'Approved for internal use',
  rejected: 'Rejected',
  revoked: 'Revoked',
  superseded: 'Superseded',
  stale: 'Stale',
  suppressed: 'Suppressed',
  ineligible: 'Ineligible',
};

export function reviewStateLabel(state: string) {
  return reviewStateLabels[state] ?? state.replaceAll('_', ' ');
}

/** A review can still be decided only while it awaits a reviewer. */
export function reviewDecidable(state: string) {
  return state === 'awaiting_review' || state === 'coverage_required';
}

/** Revocation is append-only and only meaningful for a standing review. */
export function reviewRevocable(state: string) {
  return state !== 'revoked' && state !== 'superseded';
}

/** UTC calendar months, newest first, matching the executive scorecard. */
export function reportingMonths(count: number, now = new Date()) {
  return Array.from({ length: count }, (_, index) => {
    const start = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - index - 1, 1),
    );
    const end = new Date(
      Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1),
    );
    return {
      value: start.toISOString().slice(0, 10),
      start: start.toISOString().slice(0, 10),
      end: end.toISOString().slice(0, 10),
      label: start.toISOString().slice(0, 7),
    };
  });
}

const uuid =
  /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

export function identifierError(value: unknown, required = true) {
  const text = formText(value).trim();
  if (!text) return required ? 'This field is required.' : undefined;
  return uuid.test(text) ? undefined : 'Enter a valid record identifier.';
}

/**
 * The capture request. Every eligible grant makes a union capture whose scope
 * the server derives from the grantee; no grants captures the organization's
 * own scope, which must then be named.
 */
export function captureBody(
  values: Readonly<Record<string, unknown>>,
  grantIds: readonly string[],
) {
  const month = reportingMonths(24).find(
    (item) => item.value === formText(values['month']),
  );
  if (!month) throw new Error('Choose a reporting month.');
  const union = values['source'] === 'grants';
  if (union && grantIds.length === 0)
    throw new Error('No eligible reporting grants are available.');
  const scopeId = formText(values['scopeId']).trim();
  if (!union && identifierError(scopeId))
    throw new Error('Enter the scope identifier for a direct capture.');
  const currency = formText(values['currency']).trim().toUpperCase();
  return {
    metricVersionId: formText(values['metricVersionId']),
    start: month.start,
    end: month.end,
    scopeId: union ? null : scopeId,
    grantIds: union ? [...grantIds].slice(0, 100) : [],
    currency: currency || null,
    predecessorId: formText(values['predecessorId']).trim() || null,
    filters: {},
  };
}
