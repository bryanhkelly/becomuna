import {
  ProductIcon,
  type ProductNavigationGroup,
  type ProductNavigationItem,
} from '@becomuna/brentwood';
import type { SessionData } from './lib/session.js';
import {
  destinationDefinitions,
  menuGroups,
  moreGroup,
  navigationContext,
  ownsPath,
  phoneDestinations,
  prefixScore,
  type NavigationDestinationDefinition,
} from './navigation-model.js';

/**
 * The person's menu, then the pages that have no other entry yet, folded.
 * Presentation only: canonical API authorization remains unchanged.
 */
export function buildWorkspaceNavigation(
  session: SessionData,
  pathname: string,
): ProductNavigationGroup[] {
  const context = navigationContext(session);
  const item = (
    destination: NavigationDestinationDefinition,
  ): ProductNavigationItem => ({
    id: destination.id,
    label: destination.label,
    icon: <ProductIcon name={destination.icon} />,
    href: destination.href(context),
    current: ownsPath(destination, pathname),
  });
  const menu = menuGroups(context);
  const listed = new Set(menu.flatMap((group) => group.items));
  const more = destinationDefinitions.filter(
    (destination) =>
      !destination.elsewhere &&
      !listed.has(destination) &&
      destination.visible(context),
  );
  return markCurrentDestination(
    [
      ...menu.map((group) => ({ ...group, items: group.items.map(item) })),
      ...(more.length ? [{ ...moreGroup, items: more.map(item) }] : []),
    ],
    pathname,
  );
}

/** The phone bar: a few of the same menu items, with the same current one. */
export function buildPhoneNavigation(
  session: SessionData,
  groups: readonly ProductNavigationGroup[],
): ProductNavigationItem[] {
  const items = groups.flatMap((group) => group.items);
  return phoneDestinations(navigationContext(session)).flatMap(({ id }) =>
    items.filter((item) => item.id === id),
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
      // A page a destination names as its own outranks a broader address.
      const score = Math.max(
        prefixScore(pathname, item.href),
        item.current ? pathname.length : 0,
      );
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

/**
 * Every page the person can search for: the menu and More, then the pages
 * opened from Home, from other pages or from the account menu.
 */
export function navigationDestinations(session: SessionData) {
  const context = navigationContext(session);
  const groups = buildWorkspaceNavigation(session, '');
  const listed = new Set(
    groups.flatMap((group) => group.items.map((item) => item.id)),
  );
  return [
    ...groups.flatMap((group) =>
      group.items.map((item) => ({
        id: item.id,
        label: item.label,
        href: item.href,
        group: group.label ?? 'Menu',
      })),
    ),
    ...destinationDefinitions
      .filter(
        (destination) =>
          destination.elsewhere &&
          !listed.has(destination.id) &&
          destination.visible(context),
      )
      .map((destination) => ({
        id: destination.id,
        label: destination.label,
        href: destination.href(context),
        group: 'Other pages',
      })),
  ];
}
