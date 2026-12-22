import { useCallback, useEffect } from 'react';
import { unwrap } from '../lib/api.js';
import { useSdkQuery } from '../lib/query.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import type { RequestNativeMediaCredential } from '../lib/use-native-media-room.js';
import { MutationNotice } from './mutation-notice.js';
import { EventVideoPanel } from './event-video-panel.js';
import {
  EventVideoParticipantList,
  type ParticipantDecision,
} from './event-video-participant-list.js';

const refreshMs = 10_000;

/** Calls `refresh` every ten seconds while `active`. */
function useRefreshWhile(active: boolean, refresh: () => Promise<void>) {
  useEffect(() => {
    if (!active) return undefined;
    const timer = setInterval(() => void refresh(), refreshMs);
    return () => clearInterval(timer);
  }, [active, refresh]);
}

/**
 * Becomuna-hosted video of an organization event. Organizers add, remove
 * and present, keep a waiting room and manage the people in the meeting;
 * invitees, registered people and, for a members event, people of the
 * organization join from 15 minutes before the event starts. The API
 * decides who may do what; for an appointment, or for someone outside the
 * event, it answers 404 and nothing is shown.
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
  const video = status.data;
  const manages = Boolean(video?.canManage && video.meetingKind === 'native');
  const participants = useSdkQuery(
    `${scopeKey}:event-video-participants:${eventId}:${manages ? 'on' : 'off'}`,
    async (signal) => {
      if (!manages) return null;
      return unwrap(
        await client.GET(
          '/api/v1/me/calendar/events/{eventId}/video/participants',
          { ...path, signal },
        ),
      );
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
  // A person in the waiting room sees when they are let in; organizers see
  // who arrives.
  useRefreshWhile(
    video?.admission === 'waiting' && !video.canJoin,
    status.refetch,
  );
  useRefreshWhile(manages, participants.refetch);

  if (!video) return null;
  const refresh = [status.refetch, participants.refetch];

  function run(intent: string, work: () => Promise<unknown>) {
    void change.execute(work, { intent, refresh });
  }

  const add = () =>
    run(`event-video-add:${eventId}`, async () =>
      unwrap(
        await client.POST('/api/v1/me/calendar/events/{eventId}/video', path),
      ),
    );
  const remove = () =>
    run(`event-video-remove:${eventId}`, async () =>
      unwrap(
        await client.POST(
          '/api/v1/me/calendar/events/{eventId}/video/removal',
          path,
        ),
      ),
    );
  const requestAdmission = () =>
    run(`event-video-admission:${eventId}`, async () =>
      unwrap(
        await client.POST(
          '/api/v1/me/calendar/events/{eventId}/video/admission',
          path,
        ),
      ),
    );
  const setAdmission = (admissionRequired: boolean) =>
    run(
      `event-video-settings:${eventId}:${String(admissionRequired)}`,
      async () =>
        unwrap(
          await client.PUT(
            '/api/v1/me/calendar/events/{eventId}/video/settings',
            { ...path, body: { admissionRequired } },
          ),
        ),
    );
  const decide = (personId: string, decision: ParticipantDecision) =>
    run(
      `event-video-decision:${eventId}:${personId}:${decision.state}:${String(decision.presenter)}`,
      async () =>
        unwrap(
          await client.POST(
            '/api/v1/me/calendar/events/{eventId}/video/participants/{personId}/decision',
            { params: { path: { eventId, personId } }, body: decision },
          ),
        ),
    );
  const mute = (personId: string) =>
    run(`event-video-mute:${eventId}:${personId}`, async () =>
      unwrap(
        await client.POST(
          '/api/v1/me/calendar/events/{eventId}/video/participants/{personId}/mute',
          { params: { path: { eventId, personId } } },
        ),
      ),
    );
  const attendance = (
    registrationId: string,
    state: 'registered' | 'attended' | 'no_show',
  ) =>
    run(`event-attendance:${eventId}:${registrationId}:${state}`, async () =>
      unwrap(
        await client.POST(
          '/api/v1/me/calendar/events/{eventId}/video/attendance',
          { ...path, body: { registrationId, state } },
        ),
      ),
    );

  return (
    <EventVideoPanel
      video={video}
      pending={change.pending}
      onAdd={add}
      onRemove={remove}
      onRequestAdmission={requestAdmission}
      onSetAdmission={setAdmission}
      requestCredential={requestCredential}
      participants={
        participants.data ? (
          <EventVideoParticipantList
            participants={participants.data.items}
            pending={change.pending}
            onDecide={decide}
            onMute={mute}
            onAttendance={attendance}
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
