import type { PageCommandState, QueryViewState } from '@becomuna/brentwood';
import { requestErrorMessage } from './api-error.js';

/** A query's lifecycle as a Brentwood page state. A failed read is never empty. */
export function queryView(
  query: { loading: boolean; error: unknown; data: unknown },
  loading: string,
  failure = 'This information could not be loaded.',
): QueryViewState {
  if (query.error != null && query.data === undefined)
    return {
      kind: 'error',
      message: requestErrorMessage(query.error, failure),
    };
  if (query.loading && query.data === undefined)
    return { kind: 'loading', message: loading };
  return { kind: 'ready' };
}

/** A `useSdkMutation` lifecycle as a Brentwood page command state. */
export function commandState(
  mutation: {
    pending: boolean;
    accepted: boolean;
    error: unknown;
    refreshError: unknown;
  },
  accepted: string,
  failure = 'The change could not be saved.',
): PageCommandState {
  if (mutation.pending) return { kind: 'pending' };
  if (mutation.error != null)
    return {
      kind: 'failed',
      detail: `Changes were not saved. ${requestErrorMessage(mutation.error, failure)}`,
    };
  if (mutation.refreshError != null)
    return {
      kind: 'accepted',
      detail: `${accepted} This page could not refresh; reload it before making another change.`,
    };
  if (mutation.accepted) return { kind: 'accepted', detail: accepted };
  return { kind: 'idle' };
}
