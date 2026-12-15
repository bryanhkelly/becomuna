/** Do not infer reapplication policy or retry an accepted command because
 * its status refresh failed. The server remains the enrollment authority. */
export function canSubmitInitialApplication(input: {
  submissionOpen: boolean;
  authorized: boolean;
  loading: boolean;
  failed: boolean;
  complete: boolean;
  applicationCount: number;
  accepted: boolean;
  pending: boolean;
}): boolean {
  return (
    input.submissionOpen &&
    input.authorized &&
    !input.loading &&
    !input.failed &&
    input.complete &&
    input.applicationCount === 0 &&
    !input.accepted &&
    !input.pending
  );
}

/** The caller must supply the current authorized page. A failed or refreshing
 * projection is never an authority for selecting an application to review.
 * Decided records remain selectable for authorized subsequent decisions.
 */
export function selectableAdmissionApplications<
  T extends { applicationId: string; state: string },
>(rows: readonly T[], loading: boolean, failed: boolean): T[] {
  if (loading || failed) return [];
  return rows.filter((row) =>
    ['submitted', 'under_review', 'decided'].includes(row.state),
  );
}
