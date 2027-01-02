import { unwrap } from './api.js';
import type { MeetingSchedule } from './meeting-availability.js';
import { useOptionalSdkQuery } from './query.js';
import { useScopedSdk } from './use-scoped-sdk.js';
import { useMeetingStatusRefresh } from './use-visible-refresh.js';

/**
 * Whether a class session has an online room and whether the reader may join it
 * now, kept current while shown. The API decides; without a session it waits.
 */
export function useSessionMeeting(
  occurrenceId: string | undefined,
  schedule?: MeetingSchedule,
) {
  const { client, headers, scopeKey } = useScopedSdk();
  const status = useOptionalSdkQuery(
    occurrenceId !== undefined,
    `${scopeKey}:class-session-meeting:${occurrenceId ?? ''}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/class-sessions/{occurrenceId}/meeting', {
          headers,
          signal,
          params: { path: { occurrenceId: occurrenceId ?? '' } },
        }),
      ),
  );
  useMeetingStatusRefresh(occurrenceId !== undefined, status, schedule, 0);
  return status;
}

/** The title of a class session, for a reader who may see the session. */
export function useSessionTitle(occurrenceId: string | undefined) {
  const { client, headers, scopeKey } = useScopedSdk();
  const session = useOptionalSdkQuery(
    occurrenceId !== undefined,
    `${scopeKey}:class-session-title:${occurrenceId ?? ''}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/class-sessions/{occurrenceId}', {
          headers,
          signal,
          params: { path: { occurrenceId: occurrenceId ?? '' } },
        }),
      ),
  );
  return session.data?.title || 'Live class';
}
