import type { WorkspaceSearchGroup } from '@becomuna/brentwood';
import { navigationDestinations } from '../workspace-navigation.js';
import {
  navigationContext,
  type NavigationContext,
} from '../navigation-model.js';
import type { RecordShortcut } from './record-shortcut.js';
import type { SessionData } from './session.js';

const words = (query: string) =>
  query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);

/** What a person can start from search: each opens straight into its form. */
const quickActions: readonly {
  label: string;
  /** Other words people use for it. */
  also: string;
  href: string;
  allowed: (context: NavigationContext) => boolean;
}[] = [
  {
    label: 'Send a message',
    also: 'new write conversation',
    href: '/messages?new=1',
    allowed: (context) => context.personal,
  },
  {
    label: 'Add an appointment',
    also: 'new calendar event',
    href: '/calendar/new',
    allowed: (context) => context.personal,
  },
  {
    label: 'Find a document',
    also: 'documents file files download transcript certificate',
    href: '/documents',
    allowed: (context) => context.personal,
  },
  {
    label: 'Create a program',
    also: 'new add',
    href: '/programs/new',
    allowed: (context) =>
      Boolean(context.organizationId) && context.can('write_catalog'),
  },
  {
    label: 'Create curriculum',
    also: 'new add upload',
    href: '/curriculum/new',
    allowed: (context) =>
      Boolean(context.operationId) && context.can('write_catalog'),
  },
];

/** The things this person can start here whose name matches every word. */
export function searchActions(
  session: SessionData,
  query: string,
): WorkspaceSearchGroup[] {
  const context = navigationContext(session);
  const terms = words(query);
  const items = quickActions
    .filter(({ label, also, allowed }) => {
      const text = `${label} ${also}`.toLocaleLowerCase();
      return allowed(context) && terms.every((term) => text.includes(term));
    })
    .map(({ label, href }) => ({ id: href, label }));
  return items.length ? [{ id: 'actions', label: 'Quick actions', items }] : [];
}

/**
 * Match the pages this session can open. Results come only from the navigation
 * registry, so search never reveals a destination the person's roles hide.
 */
export function searchNavigation(
  session: SessionData,
  query: string,
): WorkspaceSearchGroup[] {
  const terms = words(query);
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

/** Favorites, then records opened lately, whose name matches every word. */
export function shortcutGroups(
  shortcuts: {
    favorites: readonly RecordShortcut[];
    recent: readonly RecordShortcut[];
  },
  query: string,
): WorkspaceSearchGroup[] {
  const terms = words(query);
  const favorites = new Set(shortcuts.favorites.map((item) => item.href));
  const group = (
    id: string,
    label: string,
    items: readonly RecordShortcut[],
  ) => ({
    id,
    label,
    items: items
      .filter((item) =>
        terms.every((term) => item.title.toLocaleLowerCase().includes(term)),
      )
      .map((item) => ({
        id: item.href,
        label: item.title,
        detail: item.kindLabel,
      })),
  });
  return [
    group('favorites', 'Favorites', shortcuts.favorites),
    group(
      'recent',
      'Recently opened',
      shortcuts.recent.filter((item) => !favorites.has(item.href)),
    ),
  ].filter(({ items }) => items.length > 0);
}
