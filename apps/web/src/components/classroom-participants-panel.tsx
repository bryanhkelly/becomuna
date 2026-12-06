import {
  Button,
  EmptyState,
  QueryState,
  Select,
  Textarea,
  Notice,
  Panel,
  StatusBadge,
} from '@becomuna/brentwood';
import type { paths } from '@becomuna/sdk';
import { Link } from 'react-router-dom';
import type { ClassroomState } from '../lib/classroom-state.js';
import type { QueryResult } from '../lib/query.js';

type Participant =
  paths['/api/v1/class-sessions/{occurrenceId}/participants']['get']['responses'][200]['content']['application/json']['items'][number];
type ParticipantPage = { items: Participant[]; complete: boolean };

export function ClassroomParticipantsPanel({
  participants,
  state,
  running,
  pending,
  hasRun,
  occurrenceId,
  attendance,
  currentAttendance,
  attendanceReady,
  attendancePending,
  onAttendanceChange,
  verification,
  explanations,
  onExplanationChange,
  onDisconnect,
  onRecordAttendance,
  onRecordParticipation,
}: {
  participants: Pick<
    QueryResult<ParticipantPage>,
    'data' | 'loading' | 'error' | 'refetch'
  >;
  state: ClassroomState | undefined;
  running: boolean;
  pending: string | undefined;
  hasRun: boolean;
  occurrenceId: string;
  attendance: Record<string, string>;
  /** Current revision per participant, the expected head of a correction. */
  currentAttendance: ReadonlyMap<string, { revisionId: string; state: string }>;
  attendanceReady: boolean;
  attendancePending: string | undefined;
  onAttendanceChange: (id: string, value: string) => void;
  verification:
    | {
        requiresVerification: boolean;
        runId: string | null;
        closesAt: string | null;
        verificationOpen: boolean;
      }
    | undefined;
  explanations: Record<string, string>;
  onExplanationChange: (id: string, value: string) => void;
  onDisconnect: (id: string) => void;
  onRecordAttendance: (id: string) => void;
  onRecordParticipation: (id: string) => void;
}) {
  return (
    <Panel
      title="Participants"
      description="Physical presence, session participation, and official attendance are separate actions with separate receipts."
    >
      {participants.data && !participants.data.complete && (
        <Notice tone="attention">
          The roster is incomplete. Do not use it to determine total attendance
          or participation.
        </Notice>
      )}
      <QueryState
        loading={
          participants.loading ? 'Loading session participants.' : undefined
        }
        error={
          participants.error instanceof Error
            ? participants.error.message
            : undefined
        }
        onRetry={() => void participants.refetch()}
        isEmpty={!participants.loading && !participants.data?.items.length}
        empty={<EmptyState title="No session participants" />}
      >
        <ul className="workspace-list">
          {participants.data?.items.map((participant) => (
            <li key={participant.id}>
              <strong>{`${participant.givenName} ${participant.familyName}`}</strong>
              <small>Participant {participant.id}</small>
              {state && (
                <small>
                  {state.connections.some(
                    (connection) =>
                      connection.participantId === participant.id &&
                      connection.recentlySeen,
                  )
                    ? 'Recent device contact'
                    : state.connections.some(
                          (connection) =>
                            connection.participantId === participant.id,
                        )
                      ? 'Open connection; contact unconfirmed'
                      : 'No open device connection recorded'}
                </small>
              )}
              {state?.connections
                .filter(
                  (connection) => connection.participantId === participant.id,
                )
                .map((connection) => (
                  <Button
                    key={connection.id}
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={!running || Boolean(pending)}
                    loading={pending === 'disconnect:' + connection.id}
                    onClick={() => onDisconnect(connection.id)}
                  >
                    Disconnect {connection.deviceType} device
                  </Button>
                ))}
              <Link
                to={`/sessions/${occurrenceId}/support/${participant.personId}`}
              >
                Support and safety
              </Link>
              <div className="action-row">
                <StatusBadge>
                  {attendanceReady
                    ? (currentAttendance.get(participant.id)?.state ??
                      'Unmarked')
                    : 'Attendance not loaded'}
                </StatusBadge>
                <Select
                  aria-label={`Attendance for ${participant.givenName} ${participant.familyName}`}
                  disabled={Boolean(pending) || Boolean(attendancePending)}
                  value={attendance[participant.id] ?? ''}
                  onChange={(event) =>
                    onAttendanceChange(participant.id, event.target.value)
                  }
                >
                  <option value="">Choose a decision</option>
                  <option value="present">Present</option>
                  <option value="partial">Partial</option>
                  <option value="late">Late</option>
                  <option value="absent">Absent</option>
                  <option value="excused">Excused</option>
                </Select>
                {verification?.requiresVerification && (
                  <Textarea
                    aria-label={`Verification explanation for ${participant.givenName} ${participant.familyName}`}
                    placeholder="How you independently verified attendance"
                    maxLength={2000}
                    disabled={
                      Boolean(pending) ||
                      Boolean(attendancePending) ||
                      !verification.verificationOpen
                    }
                    value={explanations[participant.id] ?? ''}
                    onChange={(event) =>
                      onExplanationChange(participant.id, event.target.value)
                    }
                  />
                )}
                <Button
                  type="button"
                  size="sm"
                  onClick={() => onRecordAttendance(participant.id)}
                  loading={attendancePending === participant.id}
                  disabled={
                    Boolean(pending) ||
                    Boolean(attendancePending) ||
                    !attendanceReady ||
                    !attendance[participant.id] ||
                    (verification?.requiresVerification === true &&
                      (!verification.verificationOpen ||
                        !verification.runId ||
                        !explanations[participant.id]?.trim()))
                  }
                >
                  Record attendance
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => onRecordParticipation(participant.id)}
                  loading={pending === `participation:${participant.id}`}
                  disabled={!hasRun || Boolean(pending)}
                >
                  Record observed participation
                </Button>
              </div>
            </li>
          ))}
        </ul>
      </QueryState>
    </Panel>
  );
}
