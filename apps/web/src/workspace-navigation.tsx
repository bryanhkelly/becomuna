import { ProductIcon, type ProductNavigationGroup } from '@becomuna/brentwood';
import type { SessionData } from './lib/session.js';
import {
  navigationContext,
  destinationDefinitions,
  navigationGroups,
  otherRoleDestinations,
  ownsPath,
  prefixScore,
} from './navigation-model.js';

/** Presentation only: canonical API authorization remains unchanged. */
export function buildWorkspaceNavigation(
  session: SessionData,
  pathname: string,
): ProductNavigationGroup[] {
  const context = navigationContext(session);
  const groups = navigationGroups
    .map((group) => ({
      id: group.id,
      label: group.label,
      items: (group.id === 'other-roles'
        ? otherRoleDestinations(context)
        : destinationDefinitions.filter(
            (destination) =>
              destination.group === group.id && destination.visible(context),
          )
      ).map((destination) => ({
        id: destination.id,
        label: destination.label,
        icon: <ProductIcon name={destination.icon} />,
        href: destination.href(context),
        current: ownsPath(destination, pathname),
      })),
    }))
    .filter((group) => group.items.length > 0);
  return markCurrentDestination(groups, pathname);
}

/**
 * Exactly one destination is current: the item whose own path is the most
 * specific match, so a detail page such as /classes/:id highlights Classes and
 * /organizations/:id/funding highlights Funding rather than Organizations as
 * well. When no address matches, a destination that owns the route (its
 * `current` hint) stays current, so /sessions/:id highlights Sessions.
 */
export function markCurrentDestination(
  groups: ProductNavigationGroup[],
  pathname: string,
): ProductNavigationGroup[] {
  let best: { id: string; score: number } | undefined;
  for (const group of groups)
    for (const item of group.items) {
      const score = prefixScore(pathname, item.href) || (item.current ? 1 : 0);
      if (score > (best?.score ?? 0)) best = { id: item.id, score };
    }
  return groups.map((group) => ({
    ...group,
    items: group.items.map((item) => ({
      ...item,
      current: item.id === best?.id,
    })),
  }));
}

/** Every destination the navigation shows, for navigation search. */
export function navigationDestinations(
  groups: readonly ProductNavigationGroup[],
) {
  return groups.flatMap((group) =>
    group.items.map((item) => ({
      id: item.id,
      label: item.label,
      href: item.href,
      group: group.label ?? 'Workspace',
    })),
  );
}
