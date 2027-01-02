import { QueryState } from '@becomuna/brentwood';
import { useCallback } from 'react';
import { apiHeaders, unwrap, unwrapOptional } from '../lib/api.js';
import { useSdkQuery } from '../lib/query.js';
import type { RequestNativeMediaCredential } from '../lib/use-native-media-room.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { useMeetingStatusRefresh } from '../lib/use-visible-refresh.js';
import { requestErrorMessage } from '../lib/api-error.js';
import { EventVideoPanel } from './event-video-panel.js';
import { useSignedInName } from '../lib/use-signed-in-name.js';
import { MutationNotice } from './mutation-notice.js';

/**
 * Becomuna-hosted video of one study group session. The class's teaching staff
 * add, remove and present; members who may take part join from 15 minutes
 * before it starts. Nothing is shown where the organization has no video.
 */
export function StudyGroupVideo({
  classId,
  groupId,
  occurrenceId,
  title,
}: {
  classId: string;
  groupId: string;
  occurrenceId: string;
  title: string;
}) {
  const name = useSignedInName();
  const { client, context, scopeKey } = useScopedSdk();
  const request = {
    headers: apiHeaders(context),
    params: { path: { classId, groupId, occurrenceId } },
  };
  const status = useSdkQuery(
    `${scopeKey}:study-group-video:${classId}:${groupId}:${occurrenceId}`,
    async (signal) =>
      unwrapOptional(
        await client.GET(
          '/api/v1/classes/{classId}/study-groups/{groupId}/sessions/{occurrenceId}/video',
          { ...request, signal },
        ),
      ),
  );
  const change = useSdkMutation<unknown>(occurrenceId);
  const requestCredential = useCallback<RequestNativeMediaCredential>(
    async (idempotencyKey, signal) =>
      unwrap(
        await client.POST(
          '/api/v1/classes/{classId}/study-groups/{groupId}/sessions/{occurrenceId}/video/join',
          {
            headers: apiHeaders(context),
            signal,
            params: { path: { classId, groupId, occurrenceId } },
            body: { idempotencyKey },
          },
        ),
      ),
    [client, context, classId, groupId, occurrenceId],
  );
  const video = status.data;
  useMeetingStatusRefresh(video !== null, status, video);
  if (!video) {
    return status.error ? (
      <QueryState
        state={{
          kind: 'error',
          message: requestErrorMessage(
            status.error,
            'Online video could not be loaded.',
          ),
        }}
        onRetry={() => {
          void status.refetch().catch(() => undefined);
        }}
      />
    ) : null;
  }

  return (
    <EventVideoPanel
      video={{
        ...video,
        admissionRequired: false,
        admission: 'none',
        participation: video.canManage ? 'presenter' : 'participant',
      }}
      pending={change.pending}
      onAdd={() =>
        void change.execute(
          async () =>
            unwrap(
              await client.POST(
                '/api/v1/classes/{classId}/study-groups/{groupId}/sessions/{occurrenceId}/video',
                request,
              ),
            ),
          {
            intent: `study-group-video-add:${occurrenceId}`,
            refresh: [status.refetch],
          },
        )
      }
      onRemove={() =>
        void change.execute(
          async () =>
            unwrap(
              await client.POST(
                '/api/v1/classes/{classId}/study-groups/{groupId}/sessions/{occurrenceId}/video/removal',
                request,
              ),
            ),
          {
            intent: `study-group-video-remove:${occurrenceId}`,
            refresh: [status.refetch],
          },
        )
      }
      requestCredential={requestCredential}
      meeting={{ title, name }}
      audience="Group members"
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
