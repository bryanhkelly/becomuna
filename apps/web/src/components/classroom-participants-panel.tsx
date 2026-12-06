import { Button, EmptyState, QueryState, Select, WorkspaceNotice, WorkspacePanel } from '@becomuna/brentwood';
import type { paths } from '@becomuna/sdk';
import { Link } from 'react-router-dom';
import type { ClassroomState } from '../lib/classroom-state.js';
import type { QueryResult } from '../lib/query.js';

type Participant = paths['/api/v1/class-sessions/{occurrenceId}/participants']['get']['responses'][200]['content']['application/json']['items'][number];
type ParticipantPage = { items: Participant[]; complete: boolean };

export function ClassroomParticipantsPanel({ participants, state, running, pending, hasRun, occurrenceId, attendance, onAttendanceChange, onDisconnect, onRecordAttendance, onRecordParticipation }: {
  participants: Pick<QueryResult<ParticipantPage>, 'data' | 'loading' | 'error' | 'refetch'>;
  state: ClassroomState | undefined;
  running: boolean;
  pending: string | undefined;
  hasRun: boolean;
  occurrenceId: string;
  attendance: Record<string, string>;
  onAttendanceChange: (id: string, value: string) => void;
  onDisconnect: (id: string) => void;
  onRecordAttendance: (id: string) => void;
  onRecordParticipation: (id: string) => void;
}) {
  return (
            <WorkspacePanel
              title="Participants"
              description="Physical presence, session participation, and official attendance are separate actions with separate receipts."
            >
              {participants.data && !participants.data.complete && (
                <WorkspaceNotice tone="attention">
                  The roster is incomplete. Do not use it to determine total
                  attendance or participation.
                </WorkspaceNotice>
              )}
              <QueryState
                loading={
                  participants.loading
                    ? 'Loading session participants.'
                    : undefined
                }
                error={participants.error instanceof Error ? participants.error.message : undefined}
                onRetry={() => void participants.refetch()}
                isEmpty={
                  !participants.loading && !participants.data?.items.length
                }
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
                          (connection) =>
                            connection.participantId === participant.id,
                        )
                        .map((connection) => (
                          <Button
                            key={connection.id}
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={!running || Boolean(pending)}
                            loading={pending === 'disconnect:' + connection.id}
                            onClick={() =>
                              onDisconnect(connection.id)
                            }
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
                        <Select
                          aria-label={`Attendance for ${participant.givenName} ${participant.familyName}`}
                          disabled={Boolean(pending)}
                          value={attendance[participant.id] || 'present'}
                          onChange={(event) =>
                            onAttendanceChange(participant.id, event.target.value)
                          }
                        >
                          <option value="present">Present</option>
                          <option value="late">Late</option>
                          <option value="absent">Absent</option>
                          <option value="excused">Excused</option>
                        </Select>
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => onRecordAttendance(participant.id)}
                          loading={pending === `attendance:${participant.id}`}
                          disabled={Boolean(pending)}
                        >
                          Record attendance
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            onRecordParticipation(participant.id)
                          }
                          loading={
                            pending === `participation:${participant.id}`
                          }
                          disabled={!hasRun || Boolean(pending)}
                        >
                          Record observed participation
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              </QueryState>
            </WorkspacePanel>
  );
}
