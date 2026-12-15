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
