import {
  Button,
  ProductIcon,
  WorkspaceSearchDialog,
  type ProductNavigationGroup,
  type WorkspaceSearchGroup,
} from '@becomuna/brentwood';
import { useEffect, useMemo, useState } from 'react';
import { useGuardedNavigate } from './unsaved-changes-guard.js';
import { navigationDestinations } from '../workspace-navigation.js';

/**
 * Search the pages this session can already open. Results come only from the
 * role-filtered navigation registry, so search never reveals a destination
 * the navigation itself would hide.
 */
export function searchNavigation(
  groups: readonly ProductNavigationGroup[],
  query: string,
): WorkspaceSearchGroup[] {
  const terms = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const matches = navigationDestinations(groups).filter((destination) => {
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

export function NavigationSearch({
  groups,
}: {
  groups: readonly ProductNavigationGroup[];
}) {
  const navigate = useGuardedNavigate();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const results = useMemo(
    () => searchNavigation(groups, query),
    [groups, query],
  );

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (
        event.key.toLowerCase() === 'k' &&
        (event.metaKey || event.ctrlKey) &&
        !event.altKey
      ) {
        event.preventDefault();
        setOpen(true);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  function close() {
    setOpen(false);
    setQuery('');
  }

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        aria-keyshortcuts="Control+K Meta+K"
        onClick={() => setOpen(true)}
      >
        <ProductIcon name="search" />
        Find a page
      </Button>
      <WorkspaceSearchDialog
        open={open}
        onClose={close}
        query={query}
        onQueryChange={setQuery}
        groups={results}
        label="Find a page"
        onChoose={(result) => {
          close();
          void navigate(result.id);
        }}
      />
    </>
  );
}
