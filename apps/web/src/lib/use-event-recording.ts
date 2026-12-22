import { unwrap } from './api.js';
import { useSdkQuery } from './query.js';
import { useSdkMutation } from './use-sdk-mutation.js';
import { useScopedSdk } from './use-scoped-sdk.js';
import { useRefreshWhile } from './use-event-online.js';
import type { EventRecording } from '../components/event-recording.js';

/**
 * Recording of an event's Becomuna video: whether it is being recorded
 * (everyone who may join is told), and for organizers the Record and Stop
 * commands and the recordings they may download. Nothing loads while the
 * event has no Becomuna video.
 */
export function useEventRecording(
  calendarEventId: string | null,
  native: boolean,
  manages: boolean,
) {
  const { client, scopeKey } = useScopedSdk();
  const eventId = calendarEventId ?? '';
  const active = Boolean(calendarEventId && native);
  const path = { params: { path: { eventId } } };
  const status = useSdkQuery(
    `${scopeKey}:event-recording:${eventId}:${active ? 'on' : 'off'}`,
    async (signal) => {
      if (!active) return null;
      const result = await client.GET(
        '/api/v1/me/calendar/events/{eventId}/video/recording',
        { ...path, signal },
      );
      if (result.response.status === 404) return null;
      return unwrap(result);
    },
  );
  const lists = active && manages;
  const recordings = useSdkQuery(
    `${scopeKey}:event-recordings:${eventId}:${lists ? 'on' : 'off'}`,
    async (signal): Promise<EventRecording[] | null> => {
      if (!lists) return null;
      return unwrap(
        await client.GET(
          '/api/v1/me/calendar/events/{eventId}/video/recordings',
          { ...path, signal },
        ),
      ).items;
    },
  );
  // People in the meeting learn when a recording starts; organizers see a
  // stopped one become available.
  useRefreshWhile(active, status.refetch);
  useRefreshWhile(lists, recordings.refetch);

  const change = useSdkMutation<unknown>();
  const refresh = [status.refetch, recordings.refetch];
  return {
    recording: status.data?.recording ?? false,
    canRecord: status.data?.canRecord ?? false,
    recordings: recordings.data ?? null,
    change,
    start: () =>
      void change.execute(
        async (idempotencyKey) =>
          unwrap(
            await client.POST(
              '/api/v1/me/calendar/events/{eventId}/video/recording',
              { ...path, body: { idempotencyKey } },
            ),
          ),
        { intent: `event-recording-start:${eventId}`, refresh },
      ),
    stop: () =>
      void change.execute(
        async () =>
          unwrap(
            await client.POST(
              '/api/v1/me/calendar/events/{eventId}/video/recording/stop',
              path,
            ),
          ),
        { intent: `event-recording-stop:${eventId}`, refresh },
      ),
    download: (recordingId: string) =>
      void change.execute(
        async () => {
          const result = unwrap(
            await client.POST(
              '/api/v1/me/calendar/events/{eventId}/video/recordings/{recordingId}/download',
              { params: { path: { eventId, recordingId } } },
            ),
          );
          window.location.assign(result.url);
          return result;
        },
        { intent: `event-recording-download:${eventId}:${recordingId}` },
      ),
  };
}

export type EventRecordingControls = ReturnType<typeof useEventRecording>;
