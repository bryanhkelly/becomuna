import {
  OnlineMeetingParticipantList,
  type OnlineMeetingParticipantDecision,
} from '@becomuna/brentwood';

export interface EventVideoParticipant {
  personId: string;
  displayName: string;
  invited: boolean;
  registrationId: string | null;
  registrationState: 'registered' | 'attended' | 'cancelled' | 'no_show' | null;
  admission: 'waiting' | 'admitted' | 'denied' | 'removed' | null;
  presenter: boolean;
  firstJoinedAt: string | null;
  lastSeenAt: string | null;
  connected: boolean;
  connectedSeconds: number;
}

export type ParticipantDecision = OnlineMeetingParticipantDecision;

/** People in an organization event's video, for its organizers, in the
 * Brentwood participant list. A join is not attendance; organizers record
 * it on the registration. */
export function EventVideoParticipantList({
  participants,
  pending,
  onDecide,
  onMute,
  onAttendance,
}: {
  participants: EventVideoParticipant[];
  pending: boolean;
  onDecide: (personId: string, decision: ParticipantDecision) => void;
  onMute: (personId: string) => void;
  onAttendance: (
    registrationId: string,
    state: 'registered' | 'attended' | 'no_show',
  ) => void;
}) {
  return (
    <OnlineMeetingParticipantList
      participants={participants.map((person) => ({
        personId: person.personId,
        displayName: person.displayName,
        invited: person.invited,
        registrationId: person.registrationId,
        registrationState: person.registrationState,
        admission: person.admission,
        presenter: person.presenter,
        joined: person.firstJoinedAt !== null,
        connected: person.connected,
        connectedSeconds: person.connectedSeconds,
      }))}
      pending={pending}
      onDecide={onDecide}
      onMute={onMute}
      onAttendance={onAttendance}
    />
  );
}
