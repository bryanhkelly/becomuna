import { useCallback, useEffect } from 'react';
import { unwrap } from './api.js';
import { useSdkQuery } from './query.js';
import { useSdkMutation } from './use-sdk-mutation.js';
import { useScopedSdk } from './use-scoped-sdk.js';
import type { RequestNativeMediaCredential } from './use-native-media-room.js';
import type { EventVideoStatus } from '../components/event-video-panel.js';
import type {
  EventVideoParticipant,
  ParticipantDecision,
} from '../components/event-video-participant-list.js';

const refreshMs = 10_000;

/** How people join an event online, as its organizer chooses it. */
export type EventOnlineMode = 'none' | 'native' | 'link';

export interface EventMeetingLink {
  url: string | null;
  canEdit: boolean;
}

/** Calls `refresh` every ten seconds while `active`. */
export function useRefreshWhile(active: boolean, refresh: () => Promise<void>) {
  useEffect(() => {
    if (!active) return undefined;
    const timer = setInterval(() => void refresh(), refreshMs);
    return () => clearInterval(timer);
  }, [active, refresh]);
}

/**
 * The online side of one calendar event: its meeting link, its
 * Becomuna-hosted video, the people in that video and the commands that
 * change them. The API decides who may see and do what; where it answers
 * 404 the part is absent (`null`).
 */
export function useEventOnline(calendarEventId: string | null) {
  const { client, scopeKey } = useScopedSdk();
  // Nothing loads until the event is known.
  const eventId = calendarEventId ?? '';
  const path = { params: { path: { eventId } } };
  const status = useSdkQuery(
    `${scopeKey}:event-video:${eventId}`,
    async (signal): Promise<EventVideoStatus | null> => {
      if (!calendarEventId) return null;
      const result = await client.GET(
        '/api/v1/me/calendar/events/{eventId}/video',
        { ...path, signal },
      );
      if (result.response.status === 404) return null;
      return unwrap(result);
    },
  );
  const link = useSdkQuery(
    `${scopeKey}:calendar-meeting-link:${eventId}`,
    async (signal): Promise<EventMeetingLink | null> => {
      if (!calendarEventId) return null;
      const result = await client.GET(
        '/api/v1/me/calendar/events/{eventId}/meeting-link',
        { signal, params: { path: { eventId } } },
      );
      if (result.response.status === 404) return null;
      return unwrap(result);
    },
  );
  const video = status.data ?? null;
  const manages = Boolean(video?.canManage && video.meetingKind === 'native');
  const participants = useSdkQuery(
    `${scopeKey}:event-video-participants:${eventId}:${manages ? 'on' : 'off'}`,
    async (signal): Promise<EventVideoParticipant[] | null> => {
      if (!manages) return null;
      return unwrap(
        await client.GET(
          '/api/v1/me/calendar/events/{eventId}/video/participants',
          { ...path, signal },
        ),
      ).items;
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

  const refresh = [status.refetch, link.refetch, participants.refetch];
  function run(intent: string, work: () => Promise<unknown>) {
    void change.execute(work, { intent, refresh });
  }

  const addVideo = async () =>
    unwrap(
      await client.POST('/api/v1/me/calendar/events/{eventId}/video', path),
    );
  const removeVideo = async () =>
    unwrap(
      await client.POST(
        '/api/v1/me/calendar/events/{eventId}/video/removal',
        path,
      ),
    );
  const putLink = async (url: string | null) =>
    unwrap(
      await client.PUT('/api/v1/me/calendar/events/{eventId}/meeting-link', {
        params: { path: { eventId } },
        body: { url },
      }),
    );

  const linkUrl = link.data?.url ?? null;
  const nativeOn = video?.meetingKind === 'native';
  const mode: EventOnlineMode = nativeOn ? 'native' : linkUrl ? 'link' : 'none';

  return {
    loading: status.loading || link.loading,
    video,
    link: link.data ?? null,
    mode,
    participants: participants.data ?? null,
    change,
    requestCredential,
    /**
     * Makes `next` the one way people join online: an event offers either
     * Becomuna video or a link to another service, never both.
     */
    choose: (next: EventOnlineMode, url?: string) => {
      run(`event-online:${eventId}:${next}:${url ?? ''}`, async () => {
        if (next !== 'native' && nativeOn) await removeVideo();
        if (next !== 'link' && linkUrl) await putLink(null);
        if (next === 'native' && !nativeOn) return addVideo();
        if (next === 'link' && url) return putLink(url);
        return null;
      });
    },
    addVideo: () => run(`event-video-add:${eventId}`, addVideo),
    removeVideo: () => run(`event-video-remove:${eventId}`, removeVideo),
    requestAdmission: () =>
      run(`event-video-admission:${eventId}`, async () =>
        unwrap(
          await client.POST(
            '/api/v1/me/calendar/events/{eventId}/video/admission',
            path,
          ),
        ),
      ),
    setAdmission: (admissionRequired: boolean) =>
      run(
        `event-video-settings:${eventId}:${String(admissionRequired)}`,
        async () =>
          unwrap(
            await client.PUT(
              '/api/v1/me/calendar/events/{eventId}/video/settings',
              { ...path, body: { admissionRequired } },
            ),
          ),
      ),
    decide: (personId: string, decision: ParticipantDecision) =>
      run(
        `event-video-decision:${eventId}:${personId}:${decision.state}:${String(decision.presenter)}`,
        async () =>
          unwrap(
            await client.POST(
              '/api/v1/me/calendar/events/{eventId}/video/participants/{personId}/decision',
              { params: { path: { eventId, personId } }, body: decision },
            ),
          ),
      ),
    mute: (personId: string) =>
      run(`event-video-mute:${eventId}:${personId}`, async () =>
        unwrap(
          await client.POST(
            '/api/v1/me/calendar/events/{eventId}/video/participants/{personId}/mute',
            { params: { path: { eventId, personId } } },
          ),
        ),
      ),
    attendance: (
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
      ),
  };
}

export type EventOnline = ReturnType<typeof useEventOnline>;
