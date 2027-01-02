import { useCallback } from 'react';
import { unwrap } from '../lib/api.js';
import { useSdkQuery } from '../lib/query.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { useMeetingStatusRefresh } from '../lib/use-visible-refresh.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import type { RequestNativeMediaCredential } from '../lib/use-native-media-room.js';
import { useSignedInName } from '../lib/use-signed-in-name.js';
import { MutationNotice } from './mutation-notice.js';
import { EventVideoPanel } from './event-video-panel.js';
import { useMeetingRecording } from '../lib/use-meeting-recording.js';
import { EventRecordingList, eventVideoRecording } from './event-recording.js';

/**
 * Becomuna-hosted video of a person's appointment. Its owner adds, removes
 * and presents; invitees who have not declined join from 15 minutes before
 * it starts. The owner can record it; everyone in it is told. For an
 * organization event, or anyone the appointment does not involve, the API
 * answers 404 and nothing is shown.
 */
export function AppointmentVideo({
  eventId,
  title,
}: {
  eventId: string;
  title: string;
}) {
  const name = useSignedInName();
  const { client, scopeKey } = useScopedSdk();
  const path = { params: { path: { eventId } } };
  const status = useSdkQuery(
    `${scopeKey}:appointment-video:${eventId}`,
    async (signal) => {
      const result = await client.GET(
        '/api/v1/me/calendar/appointments/{eventId}/video',
        { ...path, signal },
      );
      if (result.response.status === 404) return null;
      return unwrap(result);
    },
  );
  const change = useSdkMutation<unknown>(eventId);
  const requestCredential = useCallback<RequestNativeMediaCredential>(
    async (idempotencyKey, signal) =>
      unwrap(
        await client.POST(
          '/api/v1/me/calendar/appointments/{eventId}/video/join',
          { signal, params: { path: { eventId } }, body: { idempotencyKey } },
        ),
      ),
    [client, eventId],
  );

  const video = status.data;
  useMeetingStatusRefresh(video !== null, status, video);
  const recording = useMeetingRecording(
    { kind: 'appointment', eventId },
    video?.meetingKind === 'native',
    Boolean(video?.canManage),
  );
  if (!video) return null;

  const add = () =>
    void change.execute(
      async () =>
        unwrap(
          await client.POST(
            '/api/v1/me/calendar/appointments/{eventId}/video',
            path,
          ),
        ),
      { intent: `appointment-video-add:${eventId}`, refresh: [status.refetch] },
    );
  const remove = () =>
    void change.execute(
      async () =>
        unwrap(
          await client.POST(
            '/api/v1/me/calendar/appointments/{eventId}/video/removal',
            path,
          ),
        ),
      {
        intent: `appointment-video-remove:${eventId}`,
        refresh: [status.refetch],
      },
    );

  return (
    <EventVideoPanel
      video={{
        ...video,
        admissionRequired: false,
        admission: 'none',
        participation: video.canManage ? 'presenter' : 'participant',
      }}
      pending={change.pending}
      onAdd={add}
      onRemove={remove}
      requestCredential={requestCredential}
      meeting={{ title, name }}
      audience="Invitees who have not declined"
      recording={eventVideoRecording(recording)}
      recordings={
        recording.recordings ? (
          <EventRecordingList
            recordings={recording.recordings}
            pending={recording.change.pending}
            onDownload={recording.download}
          />
        ) : null
      }
      notice={
        <MutationNotice
          error={change.error}
          refreshError={change.refreshError}
          accepted={
            change.accepted ? 'The online video change was saved.' : null
          }
        />
      }
    />
  );
}
