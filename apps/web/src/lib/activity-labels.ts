const pageLabels: Record<string, string> = {
  'me.activity': 'Opened My Activity',
  'me.settings': 'Opened Settings',
  'me.events': 'Opened My events',
  'me.calendar': 'Opened My calendar',
};

const actionLabels: Record<string, string> = {
  'me.activity.previous': 'Viewed the previous page of class history',
  'me.activity.next': 'Viewed the next page of class history',
};

/** Plain-language label for a governed personal activity observation. */
export function recordedActivityLabel(
  pageId: string,
  actionId: string | null | undefined,
): string {
  if (actionId) return actionLabels[actionId] ?? 'Took an action';
  return pageLabels[pageId] ?? 'Opened a page';
}
