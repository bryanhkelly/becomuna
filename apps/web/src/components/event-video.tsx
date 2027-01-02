import { useEventOnline } from '../lib/use-event-online.js';
import { useSignedInName } from '../lib/use-signed-in-name.js';
import { MutationNotice } from './mutation-notice.js';
import { EventVideoPanel } from './event-video-panel.js';
import { EventVideoParticipantList } from './event-video-participant-list.js';

/**
 * Becomuna-hosted video of an organization event, all in one panel, as the
 * personal calendar shows it. Organizers add, remove and present, keep a
 * waiting room and manage the people in the meeting; invitees, registered
 * people and, for a members event, people of the organization join from 15
 * minutes before the event starts. The API decides who may do what; for an
 * appointment, or for someone outside the event, it answers 404 and nothing
 * is shown.
 */
export function EventVideo({
  eventId,
  title,
}: {
  eventId: string;
  title: string;
}) {
  const online = useEventOnline(eventId);
  const meeting = useEventMeeting(title, online);
  const { video, change } = online;
  if (!video) return null;
  return (
    <EventVideoPanel
      video={video}
      pending={change.pending}
      onAdd={online.addVideo}
      onRemove={online.removeVideo}
      onRequestAdmission={online.requestAdmission}
      onSetAdmission={online.setAdmission}
      requestCredential={online.requestCredential}
      meeting={meeting}
      participants={
        online.participants ? (
          <EventVideoParticipantList
            participants={online.participants}
            pending={change.pending}
            onDecide={online.decide}
            onMute={online.mute}
            onAttendance={online.attendance}
          />
        ) : null
      }
      notice={<EventOnlineNotice online={online} />}
    />
  );
}

/** What an event's live meeting shows: its name, the person's own and, for
 * organizers, who waits to come in. */
export function useEventMeeting(
  title: string,
  online: ReturnType<typeof useEventOnline>,
) {
  const name = useSignedInName();
  const { participants } = online;
  return {
    title,
    name,
    ...(participants
      ? {
          waiting: {
            people: participants
              .filter((person) => person.admission === 'waiting')
              .map((person) => ({
                id: person.personId,
                name: person.displayName,
              })),
            onAdmit: (id: string) =>
              online.decide(id, {
                state: 'admitted',
                presenter: false,
              }),
            onDeny: (id: string) =>
              online.decide(id, {
                state: 'denied',
                presenter: false,
              }),
          },
        }
      : {}),
  };
}

/** The outcome of the last online meeting change. */
export function EventOnlineNotice({
  online,
}: {
  online: ReturnType<typeof useEventOnline>;
}) {
  return (
    <MutationNotice
      error={online.change.error}
      refreshError={online.change.refreshError}
      accepted={
        online.change.accepted ? 'The online meeting change was saved.' : null
      }
    />
  );
}
