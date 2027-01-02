import type { MeetingRoomPerson } from '@becomuna/brentwood/pages';
import type { Participant } from 'livekit-client';
import { useCallback, useEffect, useRef, type ReactNode } from 'react';
import { unwrap } from '../lib/api.js';
import { useSessionMeeting } from '../lib/session-meeting.js';
import {
  useNativeMediaRoom,
  type RequestNativeMediaCredential,
} from '../lib/use-native-media-room.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { person } from './native-media-room.js';

/** LiveKit's number for a shared screen. Only whoever teaches may share one. */
const screenShare = 3;
const teaches = (participant: Participant) =>
  participant.permissions?.canPublishSources.some(
    (source) => Number(source) === screenShare,
  ) ?? false;

/** The people in the class video for the screen at the front of a room. Only
 * whoever teaches may open it. It watches and never sends, and plays no sound:
 * the teacher's own class window does, often on the same computer. */
export function RoomScreenVideo({
  occurrenceId,
  hands,
  children,
}: {
  occurrenceId: string;
  hands: ReadonlySet<string>;
  children: (people: MeetingRoomPerson[]) => ReactNode;
}) {
  const { client, headers } = useScopedSdk();
  const meeting = useSessionMeeting(occurrenceId).data;
  const requestCredential = useCallback<RequestNativeMediaCredential>(
    async (idempotencyKey, signal) =>
      unwrap(
        await client.POST(
          '/api/v1/class-sessions/{occurrenceId}/native-media-join',
          {
            headers,
            signal,
            params: { path: { occurrenceId } },
            body: { idempotencyKey, roomScreen: true },
          },
        ),
      ),
    [client, headers, occurrenceId],
  );
  const media = useNativeMediaRoom(requestCredential);
  const available = meeting?.meetingKind === 'native' && meeting.canJoin;
  const { phase, room } = media;
  // Nobody stands at this screen, so it joins, and joins again, by itself.
  const join = useRef(media.join);
  join.current = media.join;
  const tried = useRef(false);
  useEffect(() => {
    if (!available || phase !== 'idle') return;
    const timer = window.setTimeout(
      () => {
        tried.current = true;
        void join.current();
      },
      tried.current ? 10_000 : 0,
    );
    return () => window.clearTimeout(timer);
  }, [available, phase]);

  const people = room
    ? [...room.remoteParticipants.values()]
        // Other screens only watch.
        .filter((participant) => participant.permissions?.canPublish !== false)
        .sort((one, other) => Number(teaches(other)) - Number(teaches(one)))
        .map((participant) => ({
          ...person(participant, false),
          ...(hands.has(participant.identity) ? { handRaised: true } : {}),
        }))
    : [];
  return children(people);
}
