import type { PageCommandState, QueryViewState } from '@becomuna/brentwood';
import { isAccessRefusal, requestErrorMessage } from './api-error.js';
import { formatDateTime } from './format.js';

/** A query's lifecycle as a Brentwood page state. A failed read is never empty. */
export function queryView(
  query: {
    loading: boolean;
    error: unknown;
    data: unknown;
    lastUpdatedAt?: string;
  },
  loading: string,
  failure = 'This information could not be loaded.',
): QueryViewState {
  if (isAccessRefusal(query.error))
    return {
      kind: 'restricted',
      message: requestErrorMessage(query.error, failure),
    };
  if (query.error != null && query.data === undefined)
    return {
      kind: 'error',
      message: requestErrorMessage(query.error, failure),
    };
  if (query.loading && query.data === undefined)
    return { kind: 'loading', message: loading };
  const lastUpdatedLabel = query.lastUpdatedAt
    ? formatDateTime(query.lastUpdatedAt)
    : undefined;
  if (query.loading && query.data !== undefined)
    return {
      kind: 'ready',
      retained: {
        kind: 'refreshing',
        detail: loading,
        ...(lastUpdatedLabel ? { lastUpdatedLabel } : {}),
      },
    };
  if (query.error != null && query.data !== undefined)
    return {
      kind: 'ready',
      retained: {
        kind: 'stale',
        detail:
          'Showing the last successful read. ' +
          requestErrorMessage(query.error, failure),
        ...(lastUpdatedLabel ? { lastUpdatedLabel } : {}),
      },
    };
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

/**
 * What an action and its undo show when one command turns something on and off.
 * The action says how it went, for the state it is in now; the undo only waits,
 * so the page never says both.
 */
export function switchCommands(
  mutation: Parameters<typeof commandState>[0],
  on: boolean,
  said: { on: string; off: string },
): { action: PageCommandState; undo: PageCommandState } {
  return {
    action: commandState(mutation, on ? said.on : said.off),
    undo: { kind: mutation.pending ? 'pending' : 'idle' },
  };
}
