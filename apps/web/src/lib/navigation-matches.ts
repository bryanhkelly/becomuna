import type { WorkspaceSearchGroup } from '@becomuna/brentwood';
import { navigationDestinations } from '../workspace-navigation.js';
import type { SessionData } from './session.js';

/**
 * Match the pages this session can open. Results come only from the navigation
 * registry, so search never reveals a destination the person's roles hide.
 */
export function searchNavigation(
  session: SessionData,
  query: string,
): WorkspaceSearchGroup[] {
  const terms = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const matches = navigationDestinations(session).filter((destination) => {
    const text =
      `${destination.label} ${destination.group}`.toLocaleLowerCase();
    return terms.every((term) => text.includes(term));
  });
  const byGroup = new Map<string, WorkspaceSearchGroup>();
  for (const destination of matches) {
    const group = byGroup.get(destination.group) ?? {
      id: destination.group,
      label: destination.group,
      items: [],
    };
    byGroup.set(destination.group, {
      ...group,
      items: [
        ...group.items,
        { id: destination.href, label: destination.label },
      ],
    });
  }
  return [...byGroup.values()];
}
