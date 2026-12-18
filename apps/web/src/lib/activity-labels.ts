import {
  personalActionLabel,
  personalActivityPageLabels,
  type PersonalActivityPage,
} from './activity-registry.js';

/** Plain-language label for a governed personal activity observation. */
export function recordedActivityLabel(
  pageId: string,
  actionId: string | null | undefined,
): string {
  if (actionId) return personalActionLabel(actionId) ?? 'Took an action';
  return (
    personalActivityPageLabels[pageId as PersonalActivityPage] ??
    'Opened a page'
  );
}
