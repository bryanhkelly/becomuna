import {
  EmptyState,
  QueryState,
  StatusBadge,
  WorkspaceNotice,
} from '@becomuna/brentwood';
import { Link } from 'react-router-dom';
import { formatDateTime } from '../lib/format.js';

interface AgendaItem {
  id: string;
  title: string;
  titleHref?: string;
  organization?: string;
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
    <>
      {query.data && !query.data.complete ? (
        <WorkspaceNotice tone="attention">{incompleteLabel}</WorkspaceNotice>
      ) : null}
      <QueryState
        loading={query.loading ? loadingLabel : undefined}
        error={
          query.error instanceof Error ? query.error.message : undefined
        }
        onRetry={() => void query.refetch()}
        isEmpty={
          !query.loading && items.length === 0 && query.data?.complete === true
        }
        empty={<EmptyState title={emptyLabel} />}
      >
        <ul className="workspace-list">
          {items.map((item) => (
            <li key={item.id}>
              <StatusBadge>{item.state}</StatusBadge>
              {item.titleHref ? (
                <Link to={item.titleHref}>
                  <strong>{item.title}</strong>
                </Link>
              ) : (
                <strong>{item.title}</strong>
              )}
              {item.organization ? <small>{item.organization}</small> : null}
              <small>{item.source}</small>
              <time dateTime={item.startsAt}>
                {formatDateTime(item.startsAt)}
              </time>
              <small>
                Ends{' '}
                <time dateTime={item.endsAt}>
                  {formatDateTime(item.endsAt)}
                </time>
              </small>
              <Link to={item.destination.href}>{item.destination.label}</Link>
            </li>
          ))}
        </ul>
      </QueryState>
    </>
  );
}
