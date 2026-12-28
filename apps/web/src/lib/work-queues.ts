/** Projections of authorized reads; incomplete histories never imply missing work. */
export function assignmentNeedsSubmission(
  assignmentId: string,
  submissions: readonly {
    assignmentId: string;
    state: string;
    submittedAt?: string | null;
  }[],
  complete: boolean,
): boolean | undefined {
  const sent = submissions
    .filter(
      (item) =>
        item.assignmentId === assignmentId &&
        ['submitted', 'reviewed', 'returned'].includes(item.state),
    )
    .sort((a, b) => (b.submittedAt ?? '').localeCompare(a.submittedAt ?? ''));
  // Returned work needs another submission; one sent since then answers it.
  if (sent[0] && sent[0].state !== 'returned') return false;
  return complete ? true : undefined;
}

type ReviewedSubmission = {
  state: string;
  expectedHead: number;
  releasableGradeRevisionId: string | null;
  evaluationId?: string | null;
  submittedAt?: string | null;
  releasedAt?: string | null;
};

/**
 * What a teacher owes a submission. The grade belongs to the assignment, so
 * work sent after it was returned, or after the last released grade, is new.
 */
export function submissionNeedsReview(
  item: ReviewedSubmission,
  others: readonly ReviewedSubmission[] = [],
): 'grade' | 'release' | undefined {
  if (item.releasableGradeRevisionId) return 'release';
  if (item.state !== 'submitted') return undefined;
  if (item.expectedHead === 0) return 'grade';
  if (!item.submittedAt) return undefined;
  const at = Date.parse(item.submittedAt);
  if (item.releasedAt)
    return at > Date.parse(item.releasedAt) ? 'grade' : undefined;
  return others.some(
    (other) =>
      other.state === 'returned' &&
      other.evaluationId === item.evaluationId &&
      Boolean(other.submittedAt) &&
      Date.parse(other.submittedAt ?? '') < at,
  )
    ? 'grade'
    : undefined;
}

export function matchesGradebookFilter(
  item: {
    givenName: string;
    familyName: string;
    title: string;
    releasedAt: string | null;
  },
  search: string,
  release: string,
): boolean {
  const text = [item.givenName, item.familyName, item.title]
    .join(' ')
    .toLowerCase();
  return (
    search
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .every((word) => text.includes(word)) &&
    (release === 'all' ||
      (release === 'released' ? Boolean(item.releasedAt) : !item.releasedAt))
  );
}
