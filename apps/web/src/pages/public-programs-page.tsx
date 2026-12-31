import { Button, EmptyState, ProgramCard } from '@becomuna/brentwood';
import { DiscoveryCollection, DiscoveryPage } from '@becomuna/brentwood/pages';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CursorPages, useCursorPages } from '../components/cursor-pages.js';
import { publicApi, unwrap } from '../lib/api.js';
import { formatDate } from '../lib/format.js';
import { queryView } from '../lib/page-state.js';
import { useSdkQuery } from '../lib/query.js';
import { useAddressNames } from '../lib/use-address-name.js';
import { useCanonicalAddress } from '../lib/use-canonical-address.js';
import { useDebounced } from '../lib/use-debounced.js';
import { visitOrigin } from '../lib/visit-origin.js';

const longestSearch = 120;

/** Every program with a live public page, for someone who has not signed in. */
export function PublicProgramsPage() {
  const [params, setParams] = useSearchParams();
  const [typed, setTyped] = useState(params.get('q') ?? '');
  const search = useDebounced(typed.trim().slice(0, longestSearch));
  // The place someone came from is in the first address they open.
  useEffect(() => {
    visitOrigin();
  }, []);
  useEffect(() => {
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (search) next.set('q', search);
        else next.delete('q');
        return next;
      },
      { replace: true },
    );
  }, [search, setParams]);
  useCanonicalAddress('/public/programs', 'Programs on Becomuna');
  return (
    <DiscoveryPage
      frameId="main-content"
      title="Programs"
      subtitle="Programs organizations offer on Becomuna. Open one to read about it, ask a question or apply."
      actions={
        <Button asChild variant="outline">
          <Link to="/">Sign in</Link>
        </Button>
      }
      focused={Boolean(search)}
    >
      <Programs
        key={search}
        search={search}
        typed={typed}
        onSearch={setTyped}
      />
    </DiscoveryPage>
  );
}

function Programs({
  search,
  typed,
  onSearch,
}: {
  search: string;
  typed: string;
  onSearch: (value: string) => void;
}) {
  const pages = useCursorPages();
  const query = useSdkQuery(
    `public-programs:${search}:${pages.cursor ?? ''}`,
    async (signal) =>
      unwrap(
        await publicApi().GET('/api/v1/public/programs', {
          params: {
            query: {
              limit: 24,
              ...(search ? { search } : {}),
              ...(pages.cursor ? { cursor: pages.cursor } : {}),
            },
          },
          signal,
          cache: 'no-store',
        }),
      ),
  );
  const items = query.data?.items ?? [];
  useAddressNames(query.data?.items, 'programId');
  const state = queryView(
    query,
    'Loading programs.',
    'Programs could not be loaded.',
  );
  const day = (value: string, timeZone: string | null) =>
    formatDate(value, timeZone ? { timeZone } : {});
  const count = (value: number) =>
    query.data?.nextCursor || pages.page > 1
      ? `${value} on this page`
      : value === 1
        ? '1 program'
        : `${value} programs`;
  return (
    <>
      <DiscoveryCollection
        title={search ? 'Programs that match' : 'All programs'}
        search={{
          query: typed,
          onQueryChange: onSearch,
          searchLabel: 'Search programs',
          searchPlaceholder: 'Name, subject or organization',
          onFilterChange: () => undefined,
          resultCount: items.length,
          resultCountLabel: count,
          clearLabel: 'Clear search',
          onClear: () => onSearch(''),
          filtersLabel: 'Filters',
          filtersDialogLabel: 'Filter programs',
          showResultsLabel: count,
        }}
        {...(state.kind === 'loading' ? { loading: state.message } : {})}
        {...(state.kind === 'error' ? { error: state.message } : {})}
        onRetry={() => void query.refetch()}
        empty={
          search ? (
            <EmptyState
              title="No program matches"
              description="Try another word, or clear the search to see every program."
            />
          ) : (
            <EmptyState
              title="No programs yet"
              description="A program appears here when its organization puts its page live."
            />
          )
        }
      >
        {items.length
          ? items.map((item) => (
              <ProgramCard
                key={item.programId}
                title={item.title}
                {...(item.summary ? { description: item.summary } : {})}
                href={`/public/programs/${item.programId}`}
                provider={{ name: item.organizationName }}
                status={
                  item.openNow
                    ? { label: 'Open now', tone: 'success' }
                    : { label: 'Not open yet', tone: 'neutral' }
                }
                {...(item.closesAt
                  ? { note: `Closes ${day(item.closesAt, item.timeZone)}` }
                  : item.nextStartsAt
                    ? {
                        note: `Starts ${day(item.nextStartsAt, item.timeZone)}`,
                      }
                    : {})}
                actionLabel="Read more"
              />
            ))
          : null}
      </DiscoveryCollection>
      <CursorPages
        pages={pages}
        nextCursor={query.data?.nextCursor}
        loading={query.loading}
      />
    </>
  );
}
