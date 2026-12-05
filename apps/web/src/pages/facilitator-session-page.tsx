import {
  Button,
  EmptyState,
  PageFrame,
  PageHeader,
  QueryState,
  RecordFacts,
  WorkspaceNotice,
  WorkspacePanel,
} from '@becomuna/brentwood';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { createApi, requestId, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';
import { classroomJoinUrl } from '../lib/classroom-code.js';
import { ClassroomJoinQr } from '../components/classroom-join-qr.js';
import { MeetingLaunchButton } from '../components/meeting-launch-button.js';

function messageOf(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

function dateTime(value: string): string {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

export function FacilitatorSessionPage() {
  const { occurrenceId = '' } = useParams();
  return <FacilitatorSession occurrenceId={occurrenceId} key={occurrenceId} />;
}

function FacilitatorSession({ occurrenceId }: { occurrenceId: string }) {
  const { context } = useApiContext();
  const { headers, scopeKey } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const [pending, setPending] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const [error, setError] = useState<string>();
  const [runId, setRunId] = useState<string>();
  const [promptTitle, setPromptTitle] = useState('');
  const [promptBody, setPromptBody] = useState('');
  const [pairingToken, setPairingToken] = useState<string>();
  const [pairingRunId, setPairingRunId] = useState<string>();
  const [pairingExpiry, setPairingExpiry] = useState<number>();
  const [now, setNow] = useState(() => Date.now());
  const [finished, setFinished] = useState(false);
  const [releasedPrompt, setReleasedPrompt] = useState<{
    title: string;
    body: string;
  }>();
  const displayRef = useRef<HTMLElement>(null);
  const [attendance, setAttendance] = useState<Record<string, string>>({});
  const sessions = useSdkQuery(
    `${scopeKey}:facilitated-session:${occurrenceId}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/facilitated-sessions', {
          headers,
          signal,
          params: { query: { limit: 100 } },
        }),
      ),
  );
  const participants = useSdkQuery(
    `${scopeKey}:session-participants:${occurrenceId}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/class-sessions/{occurrenceId}/participants', {
          headers,
          signal,
          params: { path: { occurrenceId }, query: { limit: 100 } },
        }),
      ),
  );
  const session = sessions.data?.items.find((item) => item.id === occurrenceId);
  const activeRunId = session?.runId || runId || undefined;
  const running = Boolean(
    session?.runId && session.state === 'in_progress' && !finished,
  );
  const pairingRemaining = pairingExpiry
    ? Math.max(0, Math.floor((pairingExpiry - now) / 1000))
    : 0;
  const joinCode =
    running &&
    pairingToken &&
    pairingRunId === activeRunId &&
    pairingRemaining > 0
      ? [occurrenceId, activeRunId, pairingToken].join('.')
      : undefined;

  useEffect(() => {
    if (!pairingExpiry) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [pairingExpiry]);

  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => void sessions.refetch(), 15000);
    return () => window.clearInterval(timer);
  }, [running, sessions.refetch]);

  async function showDisplay() {
    try {
      if (!displayRef.current?.requestFullscreen) {
        throw new Error('Fullscreen is unavailable');
      }
      await displayRef.current.requestFullscreen();
    } catch {
      setError(
        'Fullscreen is not available in this browser. The presentation panel remains available below.',
      );
    }
  }

  async function copyJoinLink() {
    if (!joinCode) return;
    try {
      await navigator.clipboard.writeText(
        classroomJoinUrl(window.location.origin, joinCode),
      );
      setNotice('Classroom join link copied.');
    } catch {
      setError('Copy was not available. Share the join code manually.');
    }
  }

  async function copyJoinCode() {
    if (!joinCode) return;
    try {
      await navigator.clipboard.writeText(joinCode);
      setNotice('Classroom join code copied.');
    } catch {
      setError('Copy was not available. Select and copy the code manually.');
    }
  }

  async function openSession() {
    if (!window.confirm('Open this scheduled instructional run?')) return;
    setPending('open');
    setError(undefined);
    try {
      const nextRunId = activeRunId || requestId();
      const result = unwrap(
        await client.POST('/api/v1/class-sessions/{occurrenceId}/open', {
          headers,
          params: { path: { occurrenceId } },
          body: { runId: nextRunId },
        }),
      );
      setRunId(result.runId);
      setNotice(`Instructional run ${result.runId} was opened by the server.`);
      await sessions.refetch();
    } catch (cause) {
      setError(messageOf(cause, 'The instructional run could not be opened.'));
    } finally {
      setPending(undefined);
    }
  }

  async function finishSession() {
    if (!activeRunId) return;
    if (
      !window.confirm(
        'Finish this instructional run? This does not mark attendance or grades.',
      )
    ) {
      return;
    }
    setPending('finish');
    setError(undefined);
    try {
      const result = unwrap(
        await client.POST('/api/v1/class-sessions/{occurrenceId}/finish', {
          headers,
          params: { path: { occurrenceId } },
          body: {
            runId: activeRunId,
            eventId: requestId(),
            requestId: requestId(),
          },
        }),
      );
      setFinished(true);
      setPairingToken(undefined);
      setPairingRunId(undefined);
      setPairingExpiry(undefined);
      setReleasedPrompt(undefined);
      setNotice(
        `Instructional run ${result.runId} was finished by the server.`,
      );
      await sessions.refetch();
    } catch (cause) {
      setError(
        messageOf(cause, 'The instructional run could not be finished.'),
      );
    } finally {
      setPending(undefined);
    }
  }

  async function openPairing() {
    if (!activeRunId || !running || pending) return;
    setPending('pairing');
    setError(undefined);
    try {
      const token = requestId();
      const startedAt = Date.now();
      const result = unwrap(
        await client.POST('/api/v1/class-runs/{runId}/pairing', {
          headers,
          params: { path: { runId: activeRunId } },
          body: { pairingToken: token, ttlSeconds: 600 },
        }),
      );
      setPairingToken(token);
      setPairingRunId(activeRunId);
      setPairingExpiry(startedAt + result.expiresInSeconds * 1000);
      setNow(Date.now());
      setNotice(
        'Pairing window opened. Share the join code only with authorized learners using registered devices.',
      );
    } catch (cause) {
      setPairingToken(undefined);
      setPairingRunId(undefined);
      setPairingExpiry(undefined);
      setError(messageOf(cause, 'The pairing window could not be opened.'));
    } finally {
      setPending(undefined);
    }
  }

  async function releaseActivity() {
    if (
      !activeRunId ||
      !running ||
      pending ||
      !promptTitle.trim() ||
      !promptBody.trim()
    )
      return;
    setPending('release');
    setError(undefined);
    try {
      const result = unwrap(
        await client.POST('/api/v1/class-runs/{runId}/activities', {
          headers,
          params: { path: { runId: activeRunId } },
          body: {
            releaseId: requestId(),
            eventId: requestId(),
            requestId: requestId(),
            prompt: { title: promptTitle.trim(), body: promptBody.trim() },
          },
        }),
      );
      setReleasedPrompt({ title: promptTitle.trim(), body: promptBody.trim() });
      setPromptTitle('');
      setPromptBody('');
      setNotice(`Activity release ${result.releaseId} was accepted.`);
    } catch (cause) {
      setError(messageOf(cause, 'The activity could not be released.'));
    } finally {
      setPending(undefined);
    }
  }

  async function recordAttendance(participantId: string) {
    const state = attendance[participantId] || 'present';
    setPending(`attendance:${participantId}`);
    setError(undefined);
    try {
      const result = unwrap(
        await client.POST(
          '/api/v1/session-participants/{participantId}/attendance',
          {
            headers,
            params: { path: { participantId } },
            body: { revisionId: requestId(), state },
          },
        ),
      );
      setNotice(
        `Attendance revision ${result.revisionId} recorded as ${result.state}.`,
      );
    } catch (cause) {
      setError(
        messageOf(
          cause,
          'Attendance was not recorded. A current revision readback may be required before correction.',
        ),
      );
    } finally {
      setPending(undefined);
    }
  }

  async function recordParticipation(participantId: string) {
    if (!activeRunId) return;
    setPending(`participation:${participantId}`);
    setError(undefined);
    try {
      const result = unwrap(
        await client.POST(
          '/api/v1/class-runs/{runId}/participants/{participantId}/participation',
          {
            headers,
            params: {
              path: { runId: activeRunId, participantId },
            },
            body: { evidenceId: requestId(), kind: 'observed' },
          },
        ),
      );
      setNotice(`Participation evidence ${result.evidenceId} was recorded.`);
    } catch (cause) {
      setError(messageOf(cause, 'Participation evidence was not recorded.'));
    } finally {
      setPending(undefined);
    }
  }

  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader
        eyebrow="Facilitator console"
        title={session?.title || 'Instructional session'}
        subtitle="Open and finish a run, release explicit activities, and record distinct participation and attendance evidence."
        actions={
          <Button asChild variant="secondary">
            <Link to="/facilitation">Back to sessions and room duties</Link>
          </Button>
        }
      />
      <QueryState
        loading={
          sessions.loading ? 'Loading the authorized session.' : undefined
        }
        error={messageOf(sessions.error, '') || undefined}
        onRetry={() => void sessions.refetch()}
        isEmpty={!sessions.loading && !session}
        empty={
          <EmptyState
            title="Session not available"
            description="No facilitated session with this occurrence is in the current bounded authorization projection."
          />
        }
      >
        {session ? (
          <div className="page-stack">
            <WorkspaceNotice tone="info">
              Opening or finishing a run does not mark attendance,
              participation, completion, or a grade. The presentation panel is a
              local display, not synchronized playback or a device-status
              monitor.
            </WorkspaceNotice>
            <MeetingLaunchButton occurrenceId={occurrenceId} schedule={session} />
            <RecordFacts
              columns={3}
              items={[
                { label: 'State', value: session.state },
                { label: 'Starts', value: dateTime(session.startsAt) },
                { label: 'Ends', value: dateTime(session.endsAt) },
                { label: 'Operation', value: session.operationId },
                { label: 'Site', value: session.siteId || 'Not attributed' },
                { label: 'Run', value: activeRunId || 'Not open' },
              ]}
            />
            <WorkspacePanel
              title="Run control"
              description="Every action requires an API receipt and can be safely refreshed."
              actions={
                <div className="action-row">
                  <Button
                    type="button"
                    onClick={() => void openSession()}
                    loading={pending === 'open'}
                    disabled={Boolean(activeRunId)}
                  >
                    Open run
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => void finishSession()}
                    loading={pending === 'finish'}
                    disabled={!running || Boolean(pending)}
                  >
                    Finish run
                  </Button>
                </div>
              }
            >
              <p>
                Actual room or device placement is not inferred from a
                reservation.
              </p>
            </WorkspacePanel>
            <WorkspacePanel
              title="Release instructional activity"
              description="The prompt is submitted as an explicit, accepted release. Learner responses remain a separate record type."
            >
              <div className="form-stack">
                <label>
                  Prompt title
                  <input
                    value={promptTitle}
                    onChange={(event) => setPromptTitle(event.target.value)}
                  />
                </label>
                <label>
                  Prompt
                  <textarea
                    value={promptBody}
                    onChange={(event) => setPromptBody(event.target.value)}
                  />
                </label>
                <div>
                  <Button
                    type="button"
                    onClick={() => void releaseActivity()}
                    loading={pending === 'release'}
                    disabled={
                      !running ||
                      Boolean(pending) ||
                      !promptTitle.trim() ||
                      !promptBody.trim()
                    }
                  >
                    Release activity
                  </Button>
                </div>
              </div>
            </WorkspacePanel>
            <WorkspacePanel
              title="Participants"
              description="Physical presence, session participation, and official attendance are separate actions with separate receipts."
            >
              <QueryState
                loading={
                  participants.loading
                    ? 'Loading session participants.'
                    : undefined
                }
                error={messageOf(participants.error, '') || undefined}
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
                      <Link
                        to={`/sessions/${occurrenceId}/support/${participant.personId}`}
                      >
                        Support and safety
                      </Link>
                      <div className="action-row">
                        <select
                          aria-label={`Attendance for ${participant.givenName} ${participant.familyName}`}
                          value={attendance[participant.id] || 'present'}
                          onChange={(event) =>
                            setAttendance((current) => ({
                              ...current,
                              [participant.id]: event.target.value,
                            }))
                          }
                        >
                          <option value="present">Present</option>
                          <option value="late">Late</option>
                          <option value="absent">Absent</option>
                          <option value="excused">Excused</option>
                        </select>
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => void recordAttendance(participant.id)}
                          loading={pending === `attendance:${participant.id}`}
                        >
                          Record attendance
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            void recordParticipation(participant.id)
                          }
                          loading={
                            pending === `participation:${participant.id}`
                          }
                          disabled={!activeRunId}
                        >
                          Record observed participation
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              </QueryState>
            </WorkspacePanel>
            <WorkspacePanel
              title="Classroom Connect"
              description="Open a short-lived pairing window for registered learner devices. The join code exists only in this page state."
              actions={
                <Button
                  type="button"
                  onClick={() => void openPairing()}
                  loading={pending === 'pairing'}
                  disabled={!running || Boolean(pending)}
                >
                  Open pairing
                </Button>
              }
            >
              {joinCode ? (
                <div className="pairing-receipt">
                  <span className="status-label">Classroom join code</span>
                  <code style={{ overflowWrap: 'anywhere' }}>{joinCode}</code>
                  <small>Expires in {pairingRemaining} seconds.</small>
                  <div>
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => void copyJoinCode()}
                    >
                      Copy join code
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => void copyJoinLink()}
                    >
                      Copy join link
                    </Button>
                  </div>
                </div>
              ) : (
                <p>No unexpired pairing code is available in this console.</p>
              )}
              <p>
                Learners open the join link or Classroom Connect from My
                Learning, sign in to their own account, and use an approved
                device ID.
              </p>
              <WorkspaceNotice tone="attention">
                Only registered devices are supported by the current pairing
                API. A pairing receipt is not a live connection, attendance or
                learning outcome.
              </WorkspaceNotice>
            </WorkspacePanel>
            <WorkspacePanel
              title="Classroom display"
              description="Project the accepted prompt and current join code without exposing the roster or staff controls."
              actions={
                <Button
                  type="button"
                  variant="secondary"
                  disabled={!running}
                  onClick={() => void showDisplay()}
                >
                  Fullscreen display
                </Button>
              }
            >
              <section
                ref={displayRef}
                aria-label="Classroom presentation"
                style={{
                  background: '#fff',
                  color: '#18212f',
                  padding: 'clamp(1rem, 4vw, 3rem)',
                  overflow: 'auto',
                }}
              >
                <h2>{session.title}</h2>
                {running ? (
                  <>
                    {releasedPrompt ? (
                      <div>
                        <h3 style={{ fontSize: 'clamp(1.5rem, 4vw, 3rem)' }}>
                          {releasedPrompt.title}
                        </h3>
                        <p
                          style={{
                            fontSize: 'clamp(1rem, 2.5vw, 2rem)',
                            whiteSpace: 'pre-wrap',
                            overflowWrap: 'anywhere',
                          }}
                        >
                          {releasedPrompt.body}
                        </p>
                      </div>
                    ) : (
                      <p>
                        Ready for instruction. No activity has been released
                        from this console.
                      </p>
                    )}
                    {joinCode && (
                      <div>
                        <h3>Join Classroom Connect</h3>
                        <ClassroomJoinQr code={joinCode} />
                        <p>
                          Open My Learning → Classroom Connect on your
                          registered device.
                        </p>
                        <code
                          style={{
                            overflowWrap: 'anywhere',
                            userSelect: 'all',
                          }}
                        >
                          {joinCode}
                        </code>
                        <p>Code expires in {pairingRemaining} seconds.</p>
                      </div>
                    )}
                  </>
                ) : (
                  <p>The session is not currently verified as running.</p>
                )}
              </section>
            </WorkspacePanel>
            {notice ? (
              <WorkspaceNotice tone="success">{notice}</WorkspaceNotice>
            ) : null}
            {error ? (
              <WorkspaceNotice tone="danger" announcement="assertive">
                {error}
              </WorkspaceNotice>
            ) : null}
          </div>
        ) : null}
      </QueryState>
    </PageFrame>
  );
}
