import type { WindowState } from '@becomuna/brentwood';
import { requestErrorMessage } from './api-error.js';

/**
 * A query's lifecycle as a Brentwood record window. A failed read is never
 * empty; `partial` reports a window the reader could not complete.
 */
export function recordWindow<T, D>(
  query: { loading: boolean; error: unknown; data: D | undefined },
  rows: (data: D) => readonly T[],
  failure = 'This information could not be loaded.',
  partial?: (data: D) => string | undefined,
): WindowState<T> {
  if (query.data === undefined) {
    if (query.error != null)
      return {
        kind: 'error',
        message: requestErrorMessage(query.error, failure),
      };
    return { kind: 'loading' };
  }
  const detail = partial?.(query.data);
  return {
    kind: 'ready',
    rows: rows(query.data),
    ...(detail ? { partial: detail } : {}),
  };
}
