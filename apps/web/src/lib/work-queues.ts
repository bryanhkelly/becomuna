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
