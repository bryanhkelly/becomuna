import {
  ProductIcon,
  type ProductNavigationGroup,
  type ProductNavigationItem,
} from '@becomuna/brentwood';
import type { SessionData } from './lib/session.js';
import {
  navigationContext,
  destinationDefinitions,
  isSiteAdministrator,
  navigationGroups,
  otherRoleDestinations,
  ownsPath,
  prefixScore,
  siteAdministrationDestinations,
  unassignedGroup,
  type NavigationDestinationDefinition,
} from './navigation-model.js';

/** Presentation only: canonical API authorization remains unchanged. */
export function buildWorkspaceNavigation(
  session: SessionData,
  pathname: string,
): ProductNavigationGroup[] {
  const context = navigationContext(session);
  const item = (
    destination: NavigationDestinationDefinition,
    label = destination.label,
    icon = destination.icon,
  ): ProductNavigationItem => ({
    id: destination.id,
    label,
    icon: <ProductIcon name={icon} />,
    href: destination.href(context),
    current: ownsPath(destination, pathname),
  });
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
      ).map((destination) => item(destination)),
    }))
    .filter((group) => group.items.length > 0);
  if (!isSiteAdministrator(context))
    return markCurrentDestination(groups, pathname);
  const primary = siteAdministrationDestinations.flatMap(
    ({ id, label, icon }) => {
      const destination = destinationDefinitions.find(
        (candidate) => candidate.id === id,
      );
      return destination ? [item(destination, label, icon)] : [];
    },
  );
  const assigned = new Set(primary.map((entry) => entry.id));
  return markCurrentDestination(
    [
      { id: 'site-administration', items: primary },
      {
        ...unassignedGroup,
        items: groups
          .flatMap((group) => group.items)
          .filter((entry) => !assigned.has(entry.id)),
      },
    ],
    pathname,
  );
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
