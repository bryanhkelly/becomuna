import { useCallback } from 'react';
import { unwrap } from '../lib/api.js';
import { useSdkQuery } from '../lib/query.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import type { RequestNativeMediaCredential } from '../lib/use-native-media-room.js';
import { MutationNotice } from './mutation-notice.js';
import { EventVideoPanel } from './event-video-panel.js';

/**
 * Becomuna-hosted video of an organization event. Organizers add, remove
 * and present; invitees and registered people join from 15 minutes before
 * the event starts. The API decides who may do what; for an appointment, or
 * for someone outside the event, it answers 404 and nothing is shown.
 */
export function EventVideo({ eventId }: { eventId: string }) {
  const { client, scopeKey } = useScopedSdk();
  const path = { params: { path: { eventId } } };
  const status = useSdkQuery(
    `${scopeKey}:event-video:${eventId}`,
    async (signal) => {
      const result = await client.GET(
        '/api/v1/me/calendar/events/{eventId}/video',
        { ...path, signal },
      );
      if (result.response.status === 404) return null;
      return unwrap(result);
    },
  );
  const change = useSdkMutation<unknown>();
  const requestCredential = useCallback<RequestNativeMediaCredential>(
    async (idempotencyKey, signal) =>
      unwrap(
        await client.POST('/api/v1/me/calendar/events/{eventId}/video/join', {
          signal,
          params: { path: { eventId } },
          body: { idempotencyKey },
        }),
      ),
    [client, eventId],
  );

  const video = status.data;
  if (!video) return null;

  function add() {
    void change.execute(
      async () =>
        unwrap(
          await client.POST('/api/v1/me/calendar/events/{eventId}/video', path),
        ),
      { intent: `event-video-add:${eventId}`, refresh: [status.refetch] },
    );
  }

  function remove() {
    void change.execute(
      async () =>
        unwrap(
          await client.POST(
            '/api/v1/me/calendar/events/{eventId}/video/removal',
            path,
          ),
        ),
      { intent: `event-video-remove:${eventId}`, refresh: [status.refetch] },
    );
  }

  return (
    <EventVideoPanel
      video={video}
      pending={change.pending}
      onAdd={add}
      onRemove={remove}
      requestCredential={requestCredential}
      notice={
        <MutationNotice
          error={change.error}
          refreshError={change.refreshError}
          accepted={
            change.accepted ? 'The online video setting was saved.' : null
          }
        />
      }
    />
  );
}
