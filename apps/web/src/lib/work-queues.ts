/** Projections of authorized reads; incomplete histories never imply missing work. */
export function assignmentNeedsSubmission(
  assignmentId: string,
  submissions: readonly { assignmentId: string; state: string }[],
  complete: boolean,
): boolean | undefined {
  if (
    submissions.some(
      (item) =>
        item.assignmentId === assignmentId &&
        ['submitted', 'reviewed', 'returned'].includes(item.state),
    )
  )
    return false;
  return complete ? true : undefined;
}

export function submissionNeedsReview(item: {
  state: string;
  expectedHead: number;
  releasableGradeRevisionId: string | null;
}): 'grade' | 'release' | undefined {
  if (item.releasableGradeRevisionId) return 'release';
  if (item.state === 'submitted' && item.expectedHead === 0) return 'grade';
  return undefined;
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
