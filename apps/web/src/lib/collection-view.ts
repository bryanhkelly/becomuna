import type { QueryViewState } from '@becomuna/brentwood';
import { requestErrorMessage } from './api-error.js';
import { queryView } from './page-state.js';

/**
 * A bounded collection read as a Brentwood page state. A failed or partial
 * read is never a confirmed empty result; a partial read keeps its rows and
 * says more may exist.
 */
export function collectionView(
  query: {
    loading: boolean;
    error: unknown;
    data: { complete: boolean } | undefined;
  },
  itemCount: number,
  loading: string,
  incomplete: string,
  failure = 'The collection could not be loaded.',
): QueryViewState {
  const state = queryView(query, loading, failure);
  if (state.kind !== 'ready' || !query.data) return state;
  if (!query.data.complete)
    return { kind: 'ready', retained: { kind: 'partial', detail: incomplete } };
  return { kind: 'ready', isEmpty: itemCount === 0 };
}

/** The read failure a page shows in place of its content: a failed read that has no retained data. */
export function queryFailure(
  query: { error: unknown; data: unknown },
  failure = 'This information could not be loaded.',
): string | undefined {
  return query.error != null && query.data === undefined
    ? requestErrorMessage(query.error, failure)
    : undefined;
}

/** A read as the window state Brentwood record pages take, keeping retained data through a refresh. */
export function windowState<T>(
  query: { loading: boolean; error: unknown; data: unknown },
  rows: readonly T[],
  partial?: string,
):
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; rows: readonly T[]; partial?: string } {
  const failure = queryFailure(query);
  if (failure !== undefined) return { kind: 'error', message: failure };
  if (query.loading && query.data === undefined) return { kind: 'loading' };
  return { kind: 'ready', rows, ...(partial ? { partial } : {}) };
}
