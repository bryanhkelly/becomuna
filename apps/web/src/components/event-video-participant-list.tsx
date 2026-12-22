import {
  Button,
  RecordList,
  RecordRow,
  StatusBadge,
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

export type ParticipantDecision = {
  state: 'admitted' | 'denied' | 'removed';
  presenter: boolean;
};

function minutes(seconds: number) {
  const value = Math.round(seconds / 60);
  return value === 1 ? '1 minute' : `${value} minutes`;
}

function detail(person: EventVideoParticipant) {
  const facts = [
    person.invited ? 'Invited' : null,
    person.registrationState === 'attended'
      ? 'Attended'
      : person.registrationState === 'no_show'
        ? 'No-show'
        : person.registrationState === 'registered'
          ? 'Registered'
          : null,
    person.firstJoinedAt
      ? `In the meeting ${minutes(person.connectedSeconds)}`
      : null,
  ].filter(Boolean);
  return facts.length ? facts.join(' · ') : undefined;
}

function status(person: EventVideoParticipant) {
  if (person.admission === 'waiting') {
    return <StatusBadge tone="attention">Waiting</StatusBadge>;
  }
  if (person.admission === 'removed') {
    return <StatusBadge tone="danger">Removed</StatusBadge>;
  }
  if (person.admission === 'denied') {
    return <StatusBadge tone="neutral">Not admitted</StatusBadge>;
  }
  if (person.connected) {
    return (
      <StatusBadge tone="success">
        {person.presenter ? 'Speaking' : 'Connected'}
      </StatusBadge>
    );
  }
  if (person.presenter) return <StatusBadge tone="info">Speaker</StatusBadge>;
  return undefined;
}

/** People in an organization event's video, for its organizers: who waits,
 * who joined and for how long, with admission, speaker, mute, removal and
 * attendance commands. A join is not attendance; organizers record it. */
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
    <RecordList
      label="People in the meeting"
      headingLevel="h3"
      presentation="plain"
      empty="Nobody has joined or asked to join yet."
    >
      {participants.map((person) => {
        const badge = status(person);
        const facts = detail(person);
        const removed =
          person.admission === 'removed' || person.admission === 'denied';
        return (
          <RecordRow
            key={person.personId}
            title={person.displayName}
            {...(facts ? { detail: facts } : {})}
            {...(badge ? { status: badge } : {})}
            actions={
              <div className="action-row">
                {person.admission === 'waiting' ? (
                  <>
                    <Button
                      type="button"
                      size="sm"
                      disabled={pending}
                      onClick={() =>
                        onDecide(person.personId, {
                          state: 'admitted',
                          presenter: false,
                        })
                      }
                    >
                      Let in
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={pending}
                      onClick={() =>
                        onDecide(person.personId, {
                          state: 'denied',
                          presenter: false,
                        })
                      }
                    >
                      Decline
                    </Button>
                  </>
                ) : null}
                {!removed && person.admission !== 'waiting' ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={pending}
                    onClick={() =>
                      onDecide(person.personId, {
                        state: 'admitted',
                        presenter: !person.presenter,
                      })
                    }
                  >
                    {person.presenter ? 'Stop speaking' : 'Make speaker'}
                  </Button>
                ) : null}
                {person.connected ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={pending}
                    onClick={() => onMute(person.personId)}
                  >
                    Mute
                  </Button>
                ) : null}
                {!removed ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    disabled={pending}
                    onClick={() =>
                      onDecide(person.personId, {
                        state: 'removed',
                        presenter: false,
                      })
                    }
                  >
                    Remove
                  </Button>
                ) : null}
                {person.registrationId &&
                person.registrationState !== 'cancelled' ? (
                  <Button
                    type="button"
                    size="sm"
                    variant={
                      person.registrationState === 'attended'
                        ? 'outline-selected'
                        : 'outline'
                    }
                    disabled={pending}
                    onClick={() =>
                      onAttendance(
                        person.registrationId ?? '',
                        person.registrationState === 'attended'
                          ? 'registered'
                          : 'attended',
                      )
                    }
                  >
                    Attended
                  </Button>
                ) : null}
                {person.registrationId &&
                person.registrationState !== 'cancelled' ? (
                  <Button
                    type="button"
                    size="sm"
                    variant={
                      person.registrationState === 'no_show'
                        ? 'outline-selected'
                        : 'outline'
                    }
                    disabled={pending}
                    onClick={() =>
                      onAttendance(
                        person.registrationId ?? '',
                        person.registrationState === 'no_show'
                          ? 'registered'
                          : 'no_show',
                      )
                    }
                  >
                    No-show
                  </Button>
                ) : null}
              </div>
            }
          />
        );
      })}
    </RecordList>
  );
}
