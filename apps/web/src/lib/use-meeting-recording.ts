import { unwrap } from './api.js';
import { useSdkQuery } from './query.js';
import { useSdkMutation } from './use-sdk-mutation.js';
import { useScopedSdk } from './use-scoped-sdk.js';
import { useRefreshWhile } from './use-event-online.js';
import type { EventRecording } from '../components/event-recording.js';

/** Which meeting is recorded: an organization event or appointment by its
 * calendar event id, or a Class Session by its occurrence id. */
export type RecordingMeeting =
  | { kind: 'event' | 'appointment'; eventId: string }
  | { kind: 'session'; occurrenceId: string };

/** The whole meeting, or only its host. */
export type RecordingMode = 'room' | 'host';

function meetingKey(meeting: RecordingMeeting) {
  return meeting.kind === 'session'
    ? `session:${meeting.occurrenceId}`
    : `${meeting.kind}:${meeting.eventId}`;
}

/** The recording calls for one meeting, by kind. */
function recordingCalls(
  client: ReturnType<typeof useScopedSdk>['client'],
  headers: ReturnType<typeof useScopedSdk>['headers'],
  meeting: RecordingMeeting,
) {
  if (meeting.kind === 'session') {
    const path = { path: { occurrenceId: meeting.occurrenceId } };
    return {
      status: async (signal: AbortSignal) =>
        client.GET('/api/v1/class-sessions/{occurrenceId}/meeting/recording', {
          headers,
          signal,
          params: path,
        }),
      list: async (signal: AbortSignal) =>
        unwrap(
          await client.GET(
            '/api/v1/class-sessions/{occurrenceId}/meeting/recordings',
            { headers, signal, params: path },
          ),
        ).items,
      start: async (idempotencyKey: string, mode: RecordingMode) =>
        unwrap(
          await client.POST(
            '/api/v1/class-sessions/{occurrenceId}/meeting/recording',
            { headers, params: path, body: { idempotencyKey, mode } },
          ),
        ),
      stop: async () =>
        unwrap(
          await client.POST(
            '/api/v1/class-sessions/{occurrenceId}/meeting/recording/stop',
            { headers, params: path },
          ),
        ),
      download: async (recordingId: string) =>
        unwrap(
          await client.POST(
            '/api/v1/class-sessions/{occurrenceId}/meeting/recordings/{recordingId}/download',
            { headers, params: { path: { ...path.path, recordingId } } },
          ),
        ),
    };
  }
  const path = { path: { eventId: meeting.eventId } };
  if (meeting.kind === 'appointment') {
    return {
      status: async (signal: AbortSignal) =>
        client.GET(
          '/api/v1/me/calendar/appointments/{eventId}/video/recording',
          {
            signal,
            params: path,
          },
        ),
      list: async (signal: AbortSignal) =>
        unwrap(
          await client.GET(
            '/api/v1/me/calendar/appointments/{eventId}/video/recordings',
            { signal, params: path },
          ),
        ).items,
      start: async (idempotencyKey: string, mode: RecordingMode) =>
        unwrap(
          await client.POST(
            '/api/v1/me/calendar/appointments/{eventId}/video/recording',
            { params: path, body: { idempotencyKey, mode } },
          ),
        ),
      stop: async () =>
        unwrap(
          await client.POST(
            '/api/v1/me/calendar/appointments/{eventId}/video/recording/stop',
            { params: path },
          ),
        ),
      download: async (recordingId: string) =>
        unwrap(
          await client.POST(
            '/api/v1/me/calendar/appointments/{eventId}/video/recordings/{recordingId}/download',
            { params: { path: { ...path.path, recordingId } } },
          ),
        ),
    };
  }
  return {
    status: async (signal: AbortSignal) =>
      client.GET('/api/v1/me/calendar/events/{eventId}/video/recording', {
        signal,
        params: path,
      }),
    list: async (signal: AbortSignal) =>
      unwrap(
        await client.GET(
          '/api/v1/me/calendar/events/{eventId}/video/recordings',
          {
            signal,
            params: path,
          },
        ),
      ).items,
    start: async (idempotencyKey: string, mode: RecordingMode) =>
      unwrap(
        await client.POST(
          '/api/v1/me/calendar/events/{eventId}/video/recording',
          {
            params: path,
            body: { idempotencyKey, mode },
          },
        ),
      ),
    stop: async () =>
      unwrap(
        await client.POST(
          '/api/v1/me/calendar/events/{eventId}/video/recording/stop',
          { params: path },
        ),
      ),
    download: async (recordingId: string) =>
      unwrap(
        await client.POST(
          '/api/v1/me/calendar/events/{eventId}/video/recordings/{recordingId}/download',
          { params: { path: { ...path.path, recordingId } } },
        ),
      ),
  };
}

/**
 * Recording of a meeting's Becomuna video: whether it is being recorded
 * (everyone who may join is told), and for the people who may record it the
 * Record and Stop commands and the recordings they may download. Nothing
 * loads while `native` is false: the meeting has no Becomuna video.
 */
export function useMeetingRecording(
  meeting: RecordingMeeting | null,
  native: boolean,
  manages: boolean,
) {
  const { client, headers, scopeKey } = useScopedSdk();
  const active = Boolean(meeting && native);
  const key = meeting ? meetingKey(meeting) : 'none';
  const calls = meeting ? recordingCalls(client, headers, meeting) : null;
  const status = useSdkQuery(
    `${scopeKey}:meeting-recording:${key}:${active ? 'on' : 'off'}`,
    async (signal) => {
      if (!active || !calls) return null;
      const result = await calls.status(signal);
      if (result.response.status === 404) return null;
      return unwrap(result);
    },
  );
  const lists = active && manages;
  const recordings = useSdkQuery(
    `${scopeKey}:meeting-recordings:${key}:${lists ? 'on' : 'off'}`,
    async (signal): Promise<EventRecording[] | null> =>
      lists && calls ? calls.list(signal) : null,
  );
  // People in the meeting learn when a recording starts; recorders see a
  // stopped one become available.
  useRefreshWhile(active, status.refetch);
  useRefreshWhile(lists, recordings.refetch);

  const change = useSdkMutation<unknown>();
  const refresh = [status.refetch, recordings.refetch];
  return {
    recording: status.data?.recording ?? false,
    mode: status.data?.mode ?? null,
    canRecord: status.data?.canRecord ?? false,
    canRecordMeeting: status.data?.canRecordMeeting ?? false,
    host: status.data?.host ?? null,
    /** In a Class Session the person recording is the host. */
    recordsSelf: meeting?.kind === 'session',
    recordings: recordings.data ?? null,
    refresh: status.refetch,
    change,
    start: (mode: RecordingMode) => {
      if (calls) {
        void change.execute(
          (idempotencyKey) => calls.start(idempotencyKey, mode),
          {
            intent: `meeting-recording-start:${key}`,
            refresh,
          },
        );
      }
    },
    stop: () => {
      if (calls) {
        void change.execute(() => calls.stop(), {
          intent: `meeting-recording-stop:${key}`,
          refresh,
        });
      }
    },
    download: (recordingId: string) => {
      if (calls) {
        void change.execute(
          async () => {
            const result = await calls.download(recordingId);
            window.location.assign(result.url);
            return result;
          },
          { intent: `meeting-recording-download:${key}:${recordingId}` },
        );
      }
    },
  };
}

export type MeetingRecordingControls = ReturnType<typeof useMeetingRecording>;
