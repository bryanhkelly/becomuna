import { EmptyState, Notice, QueryState } from '@becomuna/brentwood';
import type { ReactNode } from 'react';

/** Adapts an authorized, bounded collection to canonical feedback components.
 * Partial or failed reads must never be represented as confirmed empty results.
 */
export function CollectionState({
  query,
  itemCount,
  loadingLabel,
  emptyLabel,
  emptyDescription,
  incompleteLabel,
  children,
}: {
  query: {
    data: { complete: boolean } | undefined;
    loading: boolean;
    error: unknown;
    refetch: () => Promise<void>;
  };
  itemCount: number;
  loadingLabel: string;
  emptyLabel: string;
  emptyDescription?: string;
  incompleteLabel: string;
  children: ReactNode;
}) {
  const error =
    query.error == null
      ? undefined
      : query.error instanceof Error
        ? query.error.message
        : 'The collection could not be loaded.';
  return (
    <QueryState
      loading={query.loading ? loadingLabel : undefined}
      error={error}
      onRetry={() => void query.refetch().catch(() => undefined)}
      isEmpty={
        !query.loading &&
        error === undefined &&
        query.data?.complete === true &&
        itemCount === 0
      }
      empty={
        <EmptyState title={emptyLabel} description={emptyDescription} />
      }
    >
      {query.data?.complete === false ? (
        <Notice tone="attention">{incompleteLabel}</Notice>
      ) : null}
      {children}
    </QueryState>
  );
}
