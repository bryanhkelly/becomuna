import { EmptyState, Notice, QueryState } from '@becomuna/brentwood';
import type { ReactNode } from 'react';
import { requestErrorMessage } from '../lib/api-error.js';

/** Adapts an authorized, bounded collection to canonical feedback components.
 * Partial or failed reads must never be represented as confirmed empty results.
 */
export function CollectionState({
  query,
  itemCount,
  loadingLabel,
  emptyLabel,
  emptyDescription,
  emptyAction,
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
  /** One next step, shown only when the caller has confirmed it is permitted. */
  emptyAction?: ReactNode;
  incompleteLabel: string;
  children: ReactNode;
}) {
  const error =
    query.error == null
      ? undefined
      : requestErrorMessage(query.error, 'The collection could not be loaded.');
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
        <EmptyState
          title={emptyLabel}
          description={emptyDescription}
          {...(emptyAction ? { actions: emptyAction, kind: 'first-use' } : {})}
        />
      }
    >
      {query.data?.complete === false ? (
        <Notice tone="attention">{incompleteLabel}</Notice>
      ) : null}
      {children}
    </QueryState>
  );
}
