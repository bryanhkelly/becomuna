import { unwrap } from './api.js';
import type { MeetingSchedule } from './meeting-availability.js';
import { useOptionalSdkQuery } from './query.js';
import { useScopedSdk } from './use-scoped-sdk.js';
import { useMeetingStatusRefresh } from './use-visible-refresh.js';

/**
 * The running online session the reader may join now, kept current while shown.
 * The API decides; it names no run to anyone else.
 */
export function useOnlineRun(
  occurrenceId: string | undefined,
  schedule?: MeetingSchedule,
) {
  const { client, headers, scopeKey } = useScopedSdk();
  const run = useOptionalSdkQuery(
    occurrenceId !== undefined,
    `${scopeKey}:class-session-online-run:${occurrenceId ?? ''}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/class-sessions/{occurrenceId}/online-run', {
          headers,
          signal,
          params: { path: { occurrenceId: occurrenceId ?? '' } },
        }),
      ),
  );
  useMeetingStatusRefresh(occurrenceId !== undefined, run, schedule, 0);
  return run;
}
