import { Link, StatusBadge } from '@becomuna/brentwood';
import { Link as RouterLink } from 'react-router-dom';
import { CollectionState } from './collection-state.js';
import { formatDateTime } from '../lib/format.js';

interface AgendaItem {
  id: string;
  title: string;
  titleHref?: string;
  organization?: string;
  organizationHref?: string;
  state: string;
  source: string;
  startsAt: string;
  endsAt: string;
  destination: { href: string; label: string };
}

export function CalendarAgenda({
  query,
  items,
  loadingLabel,
  incompleteLabel,
  emptyLabel,
}: {
  query: {
    data: { complete: boolean } | undefined;
    error: unknown;
    loading: boolean;
    refetch: () => Promise<void>;
  };
  items: readonly AgendaItem[];
  loadingLabel: string;
  incompleteLabel: string;
  emptyLabel: string;
}) {
  return (
    <CollectionState
      query={query}
      itemCount={items.length}
      loadingLabel={loadingLabel}
      incompleteLabel={incompleteLabel}
      emptyLabel={emptyLabel}
    >
      <ul className="workspace-list">
        {items.map((item) => (
          <li key={item.id}>
            <StatusBadge>{item.state}</StatusBadge>
            {item.titleHref ? (
              <Link asChild variant="standalone">
                <RouterLink to={item.titleHref}>{item.title}</RouterLink>
              </Link>
            ) : (
              <strong>{item.title}</strong>
            )}
            {item.organization ? (
              item.organizationHref ? (
                <Link asChild variant="standalone">
                  <RouterLink to={item.organizationHref}>
                    {item.organization}
                  </RouterLink>
                </Link>
              ) : (
                <small>{item.organization}</small>
              )
            ) : null}
            <small>{item.source}</small>
            <time dateTime={item.startsAt}>
              {formatDateTime(item.startsAt)}
            </time>
            <small>
              Ends{' '}
              <time dateTime={item.endsAt}>{formatDateTime(item.endsAt)}</time>
            </small>
            <Link asChild>
              <RouterLink to={item.destination.href}>
                {item.destination.label}
              </RouterLink>
            </Link>
          </li>
        ))}
      </ul>
    </CollectionState>
  );
}
