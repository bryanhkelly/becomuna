import { useEventOnline } from '../lib/use-event-online.js';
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
export function EventVideo({ eventId }: { eventId: string }) {
  const online = useEventOnline(eventId);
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
