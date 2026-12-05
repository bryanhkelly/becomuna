import { iterateCollection, type paths } from '@becomuna/sdk';
import {
  ActionDialog,
  Button,
  EmptyState,
  Field,
  Input,
  PageFrame,
  PageHeader,
  QueryState,
  RecordFacts,
  Select,
  Textarea,
  WorkspaceNotice,
  WorkspacePanel,
  StatusBadge,
} from '@becomuna/brentwood';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { createApi, requestId, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';
import { useBrentwoodConfirmation } from '../lib/use-brentwood-confirmation.js';
import {
  classroomJoinPathForRun,
  classroomJoinUrl,
  createClassroomPairingToken,
} from '../lib/classroom-code.js';
import { useClassroomState } from '../lib/classroom-state.js';
import { ClassroomAssistedResponse } from '../components/classroom-assisted-response.js';
import { ClassroomMediaControls } from '../components/classroom-media-controls.js';
import { ClassroomJoinQr } from '../components/classroom-join-qr.js';
import { MeetingLaunchButton } from '../components/meeting-launch-button.js';

type AttendanceCommand = paths['/api/v1/session-participants/{participantId}/attendance']['post']['requestBody']['content']['application/json'];
type AttendanceChoice = AttendanceCommand['state'];

function attendanceChoice(value: string): AttendanceChoice | undefined {
  return value === 'present' || value === 'late' || value === 'partial' || value === 'absent' || value === 'excused' ? value : undefined;
}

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
  const { scopeKey } = useSession();
  return (
    <FacilitatorSession
      occurrenceId={occurrenceId}
      key={scopeKey + ':' + occurrenceId}
    />
  );
}

function FacilitatorSession({ occurrenceId }: { occurrenceId: string }) {
  const formId = useId();
  const { context } = useApiContext();
  const { headers, scopeKey } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const confirmation = useBrentwoodConfirmation();
  const [pending, setPending] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const [error, setError] = useState<string>();
  const [runId, setRunId] = useState<string>();
  const [promptTitle, setPromptTitle] = useState('');
  const [promptBody, setPromptBody] = useState('');
  const [promptKind, setPromptKind] = useState<'reflection' | 'poll'>(
    'reflection',
  );
  const [pollOptions, setPollOptions] = useState('');
  const options = pollOptions
    .split('\n')
    .map((option) => option.trim())
    .filter(Boolean);
  const pollValid =
    options.length >= 2 &&
    options.length <= 8 &&
    new Set(options).size === options.length &&
    options.every((option) => option.length <= 200);
  const [pairingToken, setPairingToken] = useState<string>();
  const [pairingRunId, setPairingRunId] = useState<string>();
  const [pairingExpiry, setPairingExpiry] = useState<number>();
  const [now, setNow] = useState(() => Date.now());
  const [finished, setFinished] = useState(false);
  const [releaseAttempt, setReleaseAttempt] = useState<{
    runId: string;
    releaseId: string;
    eventId: string;
    requestId: string;
    prompt: {
      title: string;
      body: string;
      kind?: 'poll';
      options?: string[];
    };
  }>();
  const [closeAttempt, setCloseAttempt] = useState<{
    releaseId: string;
    eventId: string;
    requestId: string;
  }>();
  const displayRef = useRef<HTMLElement>(null);
  const [attendance, setAttendance] = useState<
    Record<string, { state: AttendanceChoice | undefined; head: string | null; explanation: string }>
  >({});
  const [attendanceAttempt, setAttendanceAttempt] = useState<AttendanceCommand & { participantId: string }>();
  const attendanceHistory = useSdkQuery(
    `${scopeKey}:session-attendance-history:${occurrenceId}`,
    (signal) =>
      iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET(
              '/api/v1/class-sessions/{occurrenceId}/attendance',
              {
                headers,
                signal,
                params: {
                  path: { occurrenceId },
                  query: { limit: 99, ...(cursor ? { cursor } : {}) },
                },
              },
            ),
          ),
        { maxPages: 50, signal },
      ),
  );
  const verification = useSdkQuery(
    `${scopeKey}:attendance-verification:${occurrenceId}`,
    async (signal) => unwrap(await client.GET('/api/v1/class-sessions/{occurrenceId}/attendance-verification', {
      headers, signal, params: { path: { occurrenceId } },
    })),
  );
  const verificationReady = !verification.loading && !verification.error && verification.data?.verificationOpen === true;
  const needsExplanation = verification.data?.requiresVerification === true;
  const attendanceReady =
    !attendanceHistory.loading &&
    !attendanceHistory.error &&
    attendanceHistory.data?.complete === true;
  const currentAttendance = new Map(
    attendanceHistory.data?.items
      .filter((item) => item.isCurrent)
      .map((item) => [item.participantId, item]),
  );
  const sessions = useSdkQuery(
    `${scopeKey}:facilitated-session:${occurrenceId}`,
    async (signal) =>
      iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/facilitated-sessions', {
              headers,
              signal,
              params: {
                query: { limit: 99, ...(cursor ? { cursor } : {}) },
              },
            }),
          ),
        { signal, maxPages: 50 },
      ),
  );
  const participants = useSdkQuery(
    `${scopeKey}:session-participants:${occurrenceId}`,
    async (signal) =>
      iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET(
              '/api/v1/class-sessions/{occurrenceId}/participants',
              {
                headers,
                signal,
                params: {
                  path: { occurrenceId },
                  query: { limit: 99, ...(cursor ? { cursor } : {}) },
                },
              },
            ),
          ),
        { signal, maxPages: 50 },
      ),
  );
  const session = sessions.data?.items.find((item) => item.id === occurrenceId);
  const activeRunId = session?.runId || runId || undefined;
  const classroom = useClassroomState(activeRunId);
  const state =
    classroom.data?.role === 'facilitator' &&
    classroom.data.occurrenceId === occurrenceId
      ? classroom.data
      : undefined;
  const releasedPrompt = state?.activities.find(
    (activity) => !activity.closedAt,
  );
  const running = Boolean(
    session?.runId &&
    session.state === 'in_progress' &&
    state?.state === 'running' &&
    !classroom.error &&
    !finished,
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

  async function copyClassroomEntry() {
    if (!running || !activeRunId) return;
    try {
      await navigator.clipboard.writeText(
        new URL(
          classroomJoinPathForRun(activeRunId),
          window.location.origin,
        ).toString(),
      );
      setNotice(
        'Classroom entry link copied. Share the pairing code separately.',
      );
    } catch {
      setError('The entry link could not be copied. Use the full join link.');
    }
  }

  async function copyJoinCode() {
    if (!joinCode || !pairingToken) return;
    try {
      await navigator.clipboard.writeText(pairingToken);
      setNotice('Classroom join code copied.');
    } catch {
      setError('Copy was not available. Select and copy the code manually.');
    }
  }

  async function openSession() {
    if (!(await confirmation.ask('Open this scheduled instructional run?')))
      return;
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
      await Promise.all([sessions.refetch(), verification.refetch(), attendanceHistory.refetch()]);
    } catch (cause) {
      setError(messageOf(cause, 'The instructional run could not be opened.'));
    } finally {
      setPending(undefined);
    }
  }

  async function finishSession() {
    if (!activeRunId) return;
    if (
      !(await confirmation.ask(
        'Finish this instructional run? This does not mark attendance or grades.',
      ))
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
      await classroom.refetch();
      setNotice(
        `Instructional run ${result.runId} was finished by the server.`,
      );
      await Promise.all([sessions.refetch(), verification.refetch(), attendanceHistory.refetch()]);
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
      const token = createClassroomPairingToken();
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
        'Pairing window opened. Share the join code only with authorized learners. Current site policy controls device eligibility.',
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
      !promptBody.trim() ||
      (promptKind === 'poll' && !pollValid)
    )
      return;
    const next =
      releaseAttempt?.runId === activeRunId
        ? releaseAttempt
        : {
            runId: activeRunId,
            releaseId: requestId(),
            eventId: requestId(),
            requestId: requestId(),
            prompt: {
              title: promptTitle.trim(),
              body: promptBody.trim(),
              ...(promptKind === 'poll'
                ? { kind: 'poll' as const, options }
                : {}),
            },
          };
    setReleaseAttempt(next);
    setPending('release');
    setError(undefined);
    try {
      const result = unwrap(
        await client.POST('/api/v1/class-runs/{runId}/activities', {
          headers,
          params: { path: { runId: next.runId } },
          body: {
            releaseId: next.releaseId,
            eventId: next.eventId,
            requestId: next.requestId,
            prompt: next.prompt,
          },
        }),
      );
      await classroom.refetch();
      setReleaseAttempt(undefined);
      setPromptTitle('');
      setPromptBody('');
      setPollOptions('');
      setNotice(`Activity release ${result.releaseId} was accepted.`);
    } catch (cause) {
      setError(
        messageOf(
          cause,
          'Activity release not confirmed. Retry the same release.',
        ),
      );
      await classroom.refetch();
    } finally {
      setPending(undefined);
    }
  }

  async function disconnectParticipantDevice(connectionId: string) {
    if (
      !running ||
      pending ||
      !state?.connections.some((item) => item.id === connectionId)
    )
      return;
    setPending('disconnect:' + connectionId);
    setError(undefined);
    try {
      unwrap(
        await client.POST(
          '/api/v1/session-device-connections/{connectionId}/disconnect',
          {
            headers,
            params: { path: { connectionId } },
          },
        ),
      );
      setNotice(
        'Device disconnected. This does not change attendance or recorded responses.',
      );
    } catch (cause) {
      setError(
        messageOf(
          cause,
          'Device disconnect not confirmed. Retry if still connected.',
        ),
      );
    } finally {
      await classroom.refetch();
      setPending(undefined);
    }
  }

  async function closeActivity(releaseId: string) {
    if (!running || pending) return;
    const next =
      closeAttempt?.releaseId === releaseId
        ? closeAttempt
        : { releaseId, eventId: requestId(), requestId: requestId() };
    setCloseAttempt(next);
    setPending('close:' + releaseId);
    setError(undefined);
    try {
      unwrap(
        await client.POST('/api/v1/activity-releases/{releaseId}/close', {
          headers,
          params: { path: { releaseId } },
          body: { eventId: next.eventId, requestId: next.requestId },
        }),
      );
      setCloseAttempt(undefined);
      setNotice('Activity closure accepted.');
      await classroom.refetch();
    } catch (cause) {
      setError(messageOf(cause, 'Activity closure could not be confirmed.'));
      await classroom.refetch();
    } finally {
      setPending(undefined);
    }
  }

  async function recordAttendance(participantId: string) {
    if (pending) return;
    const selected = attendance[participantId];
    const currentHead =
      currentAttendance.get(participantId)?.revisionId ?? null;
    if (attendanceAttempt && attendanceAttempt.participantId !== participantId)
      return;
    if (
      !attendanceAttempt &&
      (!attendanceReady || !verificationReady || !selected?.state || selected.head !== currentHead || (needsExplanation && (!verification.data?.runId || !selected.explanation.trim() || selected.explanation.trim().length > 2000)))
    )
      return;
    const attempt = attendanceAttempt ?? (selected?.state ? {
      participantId,
      revisionId: requestId(),
      expectedHead: currentHead,
      state: selected.state,
      ...(needsExplanation ? { runId: verification.data?.runId ?? null, explanation: selected.explanation.trim() } : {}),
    } : undefined);
    if (!attempt) return;
    setAttendanceAttempt(attempt);
    setPending(`attendance:${participantId}`);
    setError(undefined);
    try {
      const result = unwrap(
        await client.POST(
          '/api/v1/session-participants/{participantId}/attendance',
          {
            headers,
            params: { path: { participantId } },
            body: {
              revisionId: attempt.revisionId,
              expectedHead: attempt.expectedHead ?? null,
              state: attempt.state,
              ...(attempt.runId ? { runId: attempt.runId, explanation: attempt.explanation ?? null } : {}),
            },
          },
        ),
      );
      setNotice(
        `Attendance revision accepted as ${result.state}. Current history is being refreshed.`,
      );
      setAttendanceAttempt(undefined);
      setAttendance((previous) => {
        const next = { ...previous };
        delete next[participantId];
        return next;
      });
      await Promise.all([attendanceHistory.refetch(), verification.refetch()]);
    } catch (cause) {
      setError(
        messageOf(
          cause,
          'Attendance was not confirmed. Retry the exact request or discard it and refresh the current revision.',
        ),
      );
      await attendanceHistory.refetch();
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
              read-only view of the current server-recorded prompt.
            </WorkspaceNotice>
            <MeetingLaunchButton
              occurrenceId={occurrenceId}
              schedule={session}
            />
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
            {state && running && (
              <ClassroomMediaControls
                key={state.runId}
                state={state}
                onAccepted={() => void classroom.refetch()}
              />
            )}
            <WorkspacePanel
              title="Release instructional activity"
              description="The prompt is submitted as an explicit, accepted release. Learner responses remain a separate record type."
            >
              <div className="form-stack">
                <Field label="Activity type" required>
                  <Select
                    id={formId + '-kind'}
                    disabled={Boolean(pending) || Boolean(releaseAttempt)}
                    value={promptKind}
                    onChange={(event) =>
                      setPromptKind(
                        event.target.value === 'poll' ? 'poll' : 'reflection',
                      )
                    }
                  >
                    <option value="reflection">Written response</option>
                    <option value="poll">Single-choice poll</option>
                  </Select>
                </Field>
                <Field label="Prompt title" required>
                  <Input
                    id={formId + '-title'}
                    disabled={Boolean(pending) || Boolean(releaseAttempt)}
                    value={promptTitle}
                    onChange={(event) => setPromptTitle(event.target.value)}
                  />
                </Field>
                <Field label="Prompt" required>
                  <Textarea
                    id={formId + '-body'}
                    disabled={Boolean(pending) || Boolean(releaseAttempt)}
                    value={promptBody}
                    onChange={(event) => setPromptBody(event.target.value)}
                  />
                </Field>
                {promptKind === 'poll' && (
                  <Field
                    label="Options (2–8 unique choices, one per line)"
                    required
                  >
                    <Textarea
                      id={formId + '-options'}
                      disabled={Boolean(pending) || Boolean(releaseAttempt)}
                      value={pollOptions}
                      onChange={(event) => setPollOptions(event.target.value)}
                      rows={5}
                    />
                  </Field>
                )}
                <div>
                  <Button
                    type="button"
                    onClick={() => void releaseActivity()}
                    loading={pending === 'release'}
                    disabled={
                      !running ||
                      Boolean(pending) ||
                      !promptTitle.trim() ||
                      !promptBody.trim() ||
                      (promptKind === 'poll' && !pollValid)
                    }
                  >
                    {releaseAttempt
                      ? 'Retry activity release'
                      : 'Release activity'}
                  </Button>
                </div>
              </div>
            </WorkspacePanel>
            <WorkspacePanel
              title="Live classroom"
              description="Server-recorded connections and responses, not inferred presence or attendance."
            >
              {classroom.error ? (
                <WorkspaceNotice tone="attention">
                  Classroom state unavailable. Retrying.
                </WorkspaceNotice>
              ) : state ? (
                <>
                  <p>
                    Recorded open connections:{' '}
                    {state.openConnectionCount ?? 'Unavailable'}
                  </p>
                  <p>
                    Recent device contacts:{' '}
                    {
                      state.connections.filter((item) => item.recentlySeen)
                        .length
                    }
                  </p>
                  <ul className="workspace-list">
                    {state.activities.map((activity) => (
                      <li key={activity.id}>
                        <strong>{activity.title}</strong>
                        <p>
                          {activity.responseCount ?? 0} learners responded ·{' '}
                          {activity.closedAt ? 'Closed' : 'Open'}
                        </p>
                        {activity.pollResults.length > 0 && (
                          <ul className="workspace-list">
                            {activity.pollResults.map((result) => (
                              <li key={result.option}>
                                <span>
                                  {result.option}: {result.count}
                                </span>
                                <meter
                                  min={0}
                                  max={Math.max(1, activity.responseCount ?? 0)}
                                  value={result.count}
                                />
                              </li>
                            ))}
                          </ul>
                        )}
                        {!activity.closedAt && (
                          <Button
                            type="button"
                            variant="outline"
                            disabled={!running || Boolean(pending)}
                            loading={pending === 'close:' + activity.id}
                            onClick={() => void closeActivity(activity.id)}
                          >
                            Close activity
                          </Button>
                        )}
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                <p>Open the instructional run to monitor classroom activity.</p>
              )}
            </WorkspacePanel>
            {releasedPrompt && participants.data && (
              <ClassroomAssistedResponse
                key={releasedPrompt.id}
                activity={releasedPrompt}
                participants={participants.data.items}
                enabled={running && !pending && !participants.error}
                onAccepted={() => void classroom.refetch()}
              />
            )}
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
                              void disconnectParticipantDevice(connection.id)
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
                        <StatusBadge>
                          {attendanceReady
                            ? (currentAttendance.get(participant.id)?.state ??
                              'Unmarked')
                            : 'Attendance not verified'}
                        </StatusBadge>
                        <Select
                          aria-label={`Attendance decision for ${participant.givenName} ${participant.familyName}`}
                          value={attendance[participant.id]?.state ?? ''}
                          disabled={
                            !attendanceReady ||
                            Boolean(pending) ||
                            Boolean(attendanceAttempt)
                          }
                          onChange={(event) =>
                            setAttendance((current) => ({
                              ...current,
                              [participant.id]: {
                                state: attendanceChoice(event.target.value),
                                explanation: current[participant.id]?.explanation ?? '',
                                head:
                                  currentAttendance.get(participant.id)
                                    ?.revisionId ?? null,
                              },
                            }))
                          }
                        >
                          <option value="">Choose a decision</option>
                          <option value="present">Present</option>
                          <option value="late">Late</option>
                          <option value="partial">Partial</option>
                          <option value="absent">Absent</option>
                          <option value="excused">Excused</option>
                        </Select>
                        {needsExplanation ? (
                          <Field label={`Independent observation for ${participant.givenName} ${participant.familyName}`}>
                            <Textarea
                              value={attendance[participant.id]?.explanation ?? ''}
                              disabled={!verificationReady || Boolean(pending) || Boolean(attendanceAttempt)}
                              maxLength={2000}
                              onChange={(event) => setAttendance((previous) => ({
                                ...previous,
                                [participant.id]: {
                                  state: previous[participant.id]?.state,
                                  head: currentAttendance.get(participant.id)?.revisionId ?? null,
                                  explanation: event.target.value,
                                },
                              }))}
                            />
                          </Field>
                        ) : null}
                        {verification.data?.closesAt ? <small>Independent verification closes {dateTime(verification.data.closesAt)}.</small> : null}
                        {!verificationReady ? <small>{verification.error instanceof Error ? verification.error.message : 'Attendance verification is unavailable or closed.'}</small> : null}
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => void recordAttendance(participant.id)}
                          loading={pending === `attendance:${participant.id}`}
                          disabled={
                            Boolean(pending) ||
                            (attendanceAttempt
                              ? attendanceAttempt.participantId !==
                                participant.id
                              : !attendanceReady ||
                                !verificationReady ||
                                (needsExplanation && (!attendance[participant.id]?.explanation.trim() || !verification.data?.runId)) ||
                                !attendance[participant.id]?.state ||
                                attendance[participant.id]?.head !==
                                  (currentAttendance.get(participant.id)
                                    ?.revisionId ?? null) ||
                                (session.state !== 'in_progress' &&
                                  session.state !== 'completed'))
                          }
                        >
                          {attendanceAttempt?.participantId === participant.id
                            ? 'Retry same attendance decision'
                            : currentAttendance.has(participant.id)
                              ? 'Correct attendance'
                              : 'Record attendance'}
                        </Button>
                        {attendanceAttempt?.participantId === participant.id ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            disabled={Boolean(pending)}
                            onClick={() => {
                              setAttendanceAttempt(undefined);
                              setAttendance({});
                              void Promise.all([attendanceHistory.refetch(), verification.refetch()]);
                            }}
                          >
                            Discard retry and refresh
                          </Button>
                        ) : null}
                        {!attendanceReady || !verificationReady ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            disabled={attendanceHistory.loading || verification.loading}
                            onClick={() => void Promise.all([attendanceHistory.refetch(), verification.refetch()])}
                          >
                            Refresh attendance history
                          </Button>
                        ) : null}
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
              description="Open a short-lived pairing window for eligible personal or registered devices. The join code exists only in this page state."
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
                  <StatusBadge>Classroom pairing code</StatusBadge>
                  <code>{pairingToken?.match(/.{1,4}/g)?.join(' ')}</code>
                  <p>Open this classroom before entering the pairing code.</p>
                  {activeRunId && (
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => void copyClassroomEntry()}
                    >
                      Copy classroom entry link
                    </Button>
                  )}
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
                Learners scan the QR code or open the full join link. They can
                also open the classroom entry page and enter the pairing code.
                Sign-in and eligible device selection are still required.
              </p>
              <WorkspaceNotice tone="attention">
                Device policies determine whether personal or registered devices
                can join. An open connection is not attendance or a learning
                outcome.
              </WorkspaceNotice>
            </WorkspacePanel>
            <WorkspacePanel
              title="Classroom display"
              description="Project the accepted prompt and current join code without exposing the roster or staff controls."
              actions={
                <div className="action-row">
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={!running}
                    onClick={() => void showDisplay()}
                  >
                    Fullscreen display
                  </Button>
                  {running && activeRunId && (
                    <Button asChild variant="secondary">
                      <Link
                        to={`/classroom/display/${activeRunId}`}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Open presentation window
                      </Link>
                    </Button>
                  )}
                </div>
              }
            >
              <section
                ref={displayRef}
                aria-label="Classroom presentation"
                style={{
                  padding: 'clamp(1rem, 4vw, 3rem)',
                  overflow: 'auto',
                }}
              >
                <h2>{session.title}</h2>
                {running ? (
                  <>
                    {releasedPrompt ? (
                      <div>
                        <h3>{releasedPrompt.title}</h3>
                        <p
                          style={{
                            whiteSpace: 'pre-wrap',
                            overflowWrap: 'anywhere',
                          }}
                        >
                          {releasedPrompt.body}
                        </p>
                      </div>
                    ) : (
                      <p>
                        Ready for instruction. No open activity is recorded.
                      </p>
                    )}
                    {joinCode && (
                      <div>
                        <h3>Join Classroom Connect</h3>
                        <ClassroomJoinQr code={joinCode} />
                        <p>
                          Scan the QR code or open the classroom entry link on
                          your eligible device before entering the code.
                        </p>
                        <code
                          style={{
                            overflowWrap: 'anywhere',
                          }}
                        >
                          {pairingToken?.match(/.{1,4}/g)?.join(' ')}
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
      <ActionDialog {...confirmation.dialog} />
    </PageFrame>
  );
}
