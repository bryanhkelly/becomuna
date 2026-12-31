import {
  Button,
  ProductIcon,
  WorkspaceSearchDialog,
} from '@becomuna/brentwood';
import { useEffect, useMemo, useState } from 'react';
import { useGuardedNavigate } from './unsaved-changes-guard.js';
import { queryFailure } from '../lib/collection-view.js';
import {
  searchActions,
  searchNavigation,
  shortcutGroups,
} from '../lib/navigation-matches.js';
import { recordGroups } from '../lib/record-matches.js';
import { useRecordShortcuts } from '../lib/record-shortcuts.js';
import { useRecordSearch } from '../lib/record-search.js';
import type { SessionData } from '../lib/session.js';
import { useSettled } from '../lib/settled.js';

export function NavigationSearch({ session }: { session: SessionData }) {
  const navigate = useGuardedNavigate();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const text = query.trim();
  const settled = useSettled(text);
  const records = useRecordSearch(open ? settled : '');
  const shortcuts = useRecordShortcuts(open);
  const searching = text.length >= 2 && (text !== settled || records.loading);
  const failure = queryFailure(records);
  // Pages and actions match at once; records follow when typing pauses, and
  // only while they still answer the text shown. Actions lead until something
  // is typed; then a page of that name comes first.
  const results = useMemo(() => {
    const pages = searchNavigation(session, query);
    const actions = searchActions(session, query);
    const own = shortcutGroups(shortcuts, query);
    const named = new Set(
      own.flatMap((group) => group.items).map(({ id }) => id),
    );
    return [
      ...(text
        ? [...own, ...pages, ...actions]
        : [...actions, ...own, ...pages]),
      // A favorite or recent record is not listed twice.
      ...(text === settled
        ? recordGroups(records.data?.items ?? [], session)
            .map((group) => ({
              ...group,
              items: group.items.filter(({ id }) => !named.has(id)),
            }))
            .filter((group) => group.items.length)
        : []),
    ];
  }, [session, query, text, settled, records.data, shortcuts]);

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
        Search
      </Button>
      <WorkspaceSearchDialog
        open={open}
        onClose={close}
        query={query}
        onQueryChange={setQuery}
        groups={results}
        label="Search pages and records"
        searching={searching}
        {...(failure !== undefined && text === settled
          ? { error: failure, onRetry: () => void records.refetch() }
          : {})}
        onChoose={(result) => {
          close();
          void navigate(result.id);
        }}
      />
    </>
  );
}
