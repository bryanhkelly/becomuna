/** A recruitment list created in this browser session. The API offers no list read yet. */
export interface RecruitmentList {
  listId: string;
  name: string;
}

const prospectStatuses: Record<string, string> = {
  new: 'New',
  contacted: 'Contacted',
  qualified: 'Qualified',
  converted: 'Converted',
  closed: 'Closed',
};

export function prospectStatusLabel(status: string) {
  return prospectStatuses[status] ?? status.replaceAll('_', ' ');
}

/** A list name as the database accepts it: 1 to 120 characters after trimming. */
export function recruitmentListNameError(value: string) {
  const name = value.trim();
  if (!name) return 'Enter a list name.';
  return name.length > 120 ? 'Use 120 characters or fewer.' : undefined;
}
