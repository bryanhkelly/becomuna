import { useRef } from 'react';
import { apiHeaders, unwrap } from './api.js';
import type { useApiContext } from './api-context.js';
import { clashText } from './class-clashes.js';

/**
 * Checks a class session's time before it is saved. The first request with a
 * clash stops and says what clashes; the same request again accepts exactly
 * those clashes.
 */
export function useClashCheck(
  {
    client,
    context,
  }: Pick<ReturnType<typeof useApiContext>, 'client' | 'context'>,
  classId: string,
  timeZone: string,
) {
  const seen = useRef('');
  return async (
    submitLabel: string,
    time: { startsAt: string; endsAt: string; occurrenceId?: string },
  ): Promise<string[]> => {
    const { clashes } = unwrap(
      await client.GET('/api/v1/classes/{classId}/schedule-check', {
        params: { path: { classId }, query: time },
        headers: apiHeaders(context),
      }),
    );
    const keys = clashes.map((clash) => clash.key);
    const request = JSON.stringify([time, keys]);
    if (keys.length && seen.current !== request) {
      seen.current = request;
      throw new Error(
        `${clashes.map((clash) => clashText(clash, timeZone)).join(' ')} Choose ${submitLabel} again to go ahead anyway.`,
      );
    }
    return keys;
  };
}
