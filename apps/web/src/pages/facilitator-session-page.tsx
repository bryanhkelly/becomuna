import { SessionConversation } from '../components/internal-messages-panel.js';
import { ClassroomActivityRelease } from '../components/classroom-activity-release.js';
import { ClassroomParticipantsPanel } from '../components/classroom-participants-panel.js';
import { ClassroomRunControls } from '../components/classroom-run-controls.js';
import { formatDateTime as dateTime } from '../lib/format.js';
import { iterateCollection } from '@becomuna/sdk';
import {
  ActionDialog,
  Button,
  EmptyState,
  PageFrame,
  PageHeader,
  QueryState,
  RecordFacts,
  Inline,
  Notice,
  PairingCodePanel,
  Panel,
  PresentationDisplay,
  QRCodePanel,
  Stack,
  StatusBadge,
  Typography,
  type PairingOffer,
  type PresentationDisplayState,
} from '@becomuna/brentwood';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { createApi, requestId, unwrap } from '../lib/api.js';
import { MutationNotice } from '../components/mutation-notice.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { useApiContext } from '../lib/api-context.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';
import { useBrentwoodConfirmation } from '../lib/use-brentwood-confirmation.js';
import {
  classroomJoinPathForRun,
  classroomJoinUrl,
  classroomDisplayPath,
  createClassroomPairingToken,
} from '../lib/classroom-code.js';
import { useClassroomState } from '../lib/classroom-state.js';
import { ClassroomAssistedResponse } from '../components/classroom-assisted-response.js';
import { ClassroomMediaControls } from '../components/classroom-media-controls.js';
import { useClassroomJoinQr } from '../components/classroom-join-qr.js';
import { ClassroomPollResults } from '../components/classroom-poll-results.js';
import { ClassroomPresentationContent } from '../components/classroom-presentation-content.js';
import { ClassroomRehearsalPanel } from '../components/classroom-rehearsal-panel.js';
import { ClassroomSessionPlanPanel } from '../components/classroom-session-plan-panel.js';
import {
  ClassroomSupervisionPanel,
  useFacilitatedRunReadiness,
} from '../components/classroom-supervision-panel.js';
import { MeetingLaunchButton } from '../components/meeting-launch-button.js';
import {
  classRecordLink,
  institutionalScopeLink,
} from '../lib/person-record-links.js';

function messageOf(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

const attendanceStates = [
  'present',
  'absent',
  'late',
  'excused',
  'partial',
] as const;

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
  const { context } = useApiContext();
  const { headers, scopeKey, session: account } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const confirmation = useBrentwoodConfirmation();
  const [pending, setPending] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const [error, setError] = useState<string>();
  const [runId, setRunId] = useState<string>();
  const [openAttempt, setOpenAttempt] = useState<string>();
  const [finishAttempt, setFinishAttempt] = useState<{
    runId: string;
    eventId: string;
    requestId: string;
  }>();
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
  const displayRef = useRef<HTMLDivElement>(null);
  const [attendance, setAttendance] = useState<Record<string, string>>({});
  const [explanations, setExplanations] = useState<Record<string, string>>({});
  const [attendanceTarget, setAttendanceTarget] = useState<string>();
  const attendanceMutation = useSdkMutation<{
    revisionId: string;
    state: string;
  }>();
  // Corrections name the current revision as their expected head; the
  // server rejects a stale head instead of silently overwriting history.
  const attendanceHistory = useSdkQuery(
    `${scopeKey}:session-attendance-history:${occurrenceId}`,
    async (signal) =>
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
        { signal, maxPages: 50 },
      ),
  );
  const currentAttendance = useMemo(
    () =>
      new Map(
        (attendanceHistory.data?.items ?? [])
          .filter((item) => item.isCurrent)
          .map((item) => [
            item.participantId,
            { revisionId: item.revisionId, state: item.state },
          ]),
      ),
    [attendanceHistory.data],
  );
  // Facilitated sessions need the exact run and an independent explanation;
  // the server decides whether verification applies and when it closes.
  const verification = useSdkQuery(
    `${scopeKey}:attendance-verification:${occurrenceId}`,
    async (signal) =>
      unwrap(
        await client.GET(
          '/api/v1/class-sessions/{occurrenceId}/attendance-verification',
          { headers, signal, params: { path: { occurrenceId } } },
        ),
      ),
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
  const organizationId = account?.workspace.organizationId;
  const siteLink =
    session?.siteId && organizationId
      ? institutionalScopeLink({
          organizationId,
          scopeKind: 'site',
          scopeId: session.siteId,
        })
      : null;
  const activeRunId = session?.runId || runId || undefined;
  const planEditingEnabled =
    Boolean(session) &&
    !activeRunId &&
    session?.state === 'scheduled' &&
    !finished;
  const activityPlan = useSdkQuery(
    `${scopeKey}:session-activity-plan:${occurrenceId}`,
    async (signal) => {
      if (!planEditingEnabled) return null;
      return unwrap(
        await client.GET(
          '/api/v1/class-sessions/{occurrenceId}/activity-plan',
          {
            headers,
            signal,
            params: { path: { occurrenceId } },
          },
        ),
      );
    },
  );
  const planReady = (activityPlan.data?.items.length ?? 0) > 0;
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
  const joinQr = useClassroomJoinQr(joinCode);
  const runReadiness = useFacilitatedRunReadiness(occurrenceId);
  const groupedPairingToken = pairingToken?.match(/.{1,4}/g)?.join(' ');
  const pairingOffer: PairingOffer =
    joinCode && groupedPairingToken
      ? {
          kind: 'active',
          code: groupedPairingToken,
          expiresLabel: `in ${pairingRemaining} seconds`,
          qr: joinQr,
        }
      : running && pairingToken && pairingRunId === activeRunId
        ? {
            kind: 'expired',
            detail:
              'The pairing code expired. Generate a new code so more devices can join.',
          }
        : {
            kind: 'unavailable',
            detail: running
              ? 'No unexpired pairing code is available in this console.'
              : 'Pairing opens while the instructional session is running.',
          };
  const displayState: PresentationDisplayState = running
    ? { kind: 'ready' }
    : {
        kind: 'waiting',
        detail: 'The session is not currently verified as running.',
      };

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

  async function copyPresentationLink() {
    if (!activeRunId || !joinCode || !pairingExpiry) return;
    try {
      await navigator.clipboard.writeText(
        new URL(
          classroomDisplayPath(activeRunId, joinCode, pairingExpiry),
          window.location.origin,
        ).toString(),
      );
      setNotice(
        'Presentation display link copied. Open it on the projector without signing in.',
      );
    } catch {
      setError(
        'The presentation link could not be copied. Use Open presentation window instead.',
      );
    }
  }

  async function openSession() {
    if (pending || activeRunId) return;
    if (planEditingEnabled && !planReady) {
      setError(
        'A session activity plan is required. Sync from the adopted curriculum before opening the run.',
      );
      return;
    }
    if (!(await confirmation.ask('Open this scheduled instructional run?')))
      return;
    const nextRunId = openAttempt ?? requestId();
    setOpenAttempt(nextRunId);
    setPending('open');
    setError(undefined);
    setNotice(undefined);
    try {
      const result = unwrap(
        await client.POST('/api/v1/class-sessions/{occurrenceId}/open', {
          headers,
          params: { path: { occurrenceId } },
          body: { runId: nextRunId },
        }),
      );
      setRunId(result.runId);
      setOpenAttempt(undefined);
      setNotice(`Instructional run ${result.runId} was opened by the server.`);
      await sessions.refetch();
    } catch {
      setError(
        'Run opening was not confirmed. Check the refreshed session or retry the same request.',
      );
      await sessions.refetch();
    } finally {
      setPending(undefined);
    }
  }

  async function finishSession() {
    if (!activeRunId || !running || pending) return;
    if (
      !(await confirmation.ask(
        'Finish this instructional run? This does not mark attendance or grades.',
      ))
    ) {
      return;
    }
    const attempt =
      finishAttempt?.runId === activeRunId
        ? finishAttempt
        : { runId: activeRunId, eventId: requestId(), requestId: requestId() };
    setFinishAttempt(attempt);
    setPending('finish');
    setError(undefined);
    setNotice(undefined);
    try {
      const result = unwrap(
        await client.POST('/api/v1/class-sessions/{occurrenceId}/finish', {
          headers,
          params: { path: { occurrenceId } },
          body: attempt,
        }),
      );
      setFinished(true);
      setFinishAttempt(undefined);
      setPairingToken(undefined);
      setPairingRunId(undefined);
      setPairingExpiry(undefined);
      await classroom.refetch();
      setNotice(
        `Instructional run ${result.runId} was finished by the server.`,
      );
      await sessions.refetch();
    } catch {
      setError(
        'Run closure was not confirmed. Check the refreshed session or retry the same request.',
      );
      await sessions.refetch();
      await classroom.refetch();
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
    const state = attendanceStates.find(
      (item) => item === attendance[participantId],
    );
    if (!state || !attendanceHistory.data) return;
    const explanation = explanations[participantId]?.trim() ?? '';
    const required = verification.data?.requiresVerification === true;
    const verifiedRunId = verification.data?.runId ?? null;
    if (required && (!verifiedRunId || !explanation)) return;
    const expectedHead =
      currentAttendance.get(participantId)?.revisionId ?? null;
    setAttendanceTarget(participantId);
    setError(undefined);
    // An unchanged decision retries with the same revision ID; any edit,
    // or a new current head, is a new command.
    await attendanceMutation.execute(
      async (revisionId) =>
        unwrap(
          await client.POST(
            '/api/v1/session-participants/{participantId}/attendance',
            {
              headers,
              params: { path: { participantId } },
              body: {
                revisionId,
                expectedHead,
                state,
                ...(required ? { runId: verifiedRunId, explanation } : {}),
              },
            },
          ),
        ),
      {
        intent: JSON.stringify([
          participantId,
          state,
          expectedHead,
          required ? verifiedRunId : null,
          required ? explanation : null,
        ]),
        onAccepted: () => {
          setAttendance((current) => {
            const next = { ...current };
            delete next[participantId];
            return next;
          });
          setExplanations((current) => {
            const next = { ...current };
            delete next[participantId];
            return next;
          });
        },
        refresh: [attendanceHistory.refetch, verification.refetch],
      },
    );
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
            <Notice tone="info">
              Opening or finishing a run does not mark attendance,
              participation, completion, or a grade. The presentation panel is a
              read-only view of the current server-recorded prompt.
            </Notice>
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
                {
                  label: 'Class',
                  value: (
                    <Link to={classRecordLink(session.classId).href}>
                      {session.classId}
                    </Link>
                  ),
                },
                {
                  label: 'Site',
                  value: siteLink ? (
                    <Link to={siteLink.href}>{session.siteId}</Link>
                  ) : (
                    session.siteId || 'Not attributed'
                  ),
                },
                { label: 'Run', value: activeRunId || 'Not open' },
              ]}
            />
            <ClassroomSupervisionPanel occurrenceId={occurrenceId} />
            <ClassroomSessionPlanPanel
              occurrenceId={occurrenceId}
              enabled={planEditingEnabled}
              canManage={Boolean(
                account?.workspace.capabilities.includes('write_catalog'),
              )}
              onPlanUpdated={() => void activityPlan.refetch()}
            />
            <ClassroomRehearsalPanel
              occurrenceId={occurrenceId}
              enabled={planEditingEnabled && planReady}
            />
            <ClassroomRunControls
              hasRun={Boolean(activeRunId)}
              running={running}
              pending={pending}
              retryOpen={Boolean(openAttempt)}
              retryFinish={Boolean(finishAttempt)}
              openBlocked={
                (planEditingEnabled && !planReady) || !runReadiness.ready
              }
              openBlockedReason={
                planEditingEnabled && !planReady
                  ? 'Sync the session activity plan before opening the live run.'
                  : runReadiness.reason
              }
              onOpen={() => void openSession()}
              onFinish={() => void finishSession()}
            />
            {state && running && (
              <ClassroomMediaControls
                key={state.runId}
                state={state}
                onAccepted={() => void classroom.refetch()}
              />
            )}
            <ClassroomActivityRelease
              running={running}
              pending={pending}
              retryRelease={Boolean(releaseAttempt)}
              promptKind={promptKind}
              promptTitle={promptTitle}
              promptBody={promptBody}
              pollOptions={pollOptions}
              pollValid={pollValid}
              setPromptKind={setPromptKind}
              setPromptTitle={setPromptTitle}
              setPromptBody={setPromptBody}
              setPollOptions={setPollOptions}
              onRelease={() => void releaseActivity()}
            />
            <Panel
              title="Live classroom"
              description="Server-recorded connections and responses, not inferred presence or attendance."
            >
              {classroom.error ? (
                <Notice tone="attention">
                  Classroom state unavailable. Retrying.
                </Notice>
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
                          <ClassroomPollResults
                            results={activity.pollResults}
                            total={Math.max(1, activity.responseCount ?? 0)}
                          />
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
            </Panel>
            {releasedPrompt && participants.data && (
              <ClassroomAssistedResponse
                key={releasedPrompt.id}
                activity={releasedPrompt}
                participants={participants.data.items}
                enabled={running && !pending && !participants.error}
                onAccepted={() => void classroom.refetch()}
              />
            )}
            {verification.data?.requiresVerification ? (
              <Panel
                title="Independent verification"
                description="Facilitated attendance requires the exact run and your own explanation while verification is open."
              >
                <RecordFacts
                  columns={2}
                  items={[
                    {
                      label: 'Verification window',
                      value: verification.data.verificationOpen
                        ? 'Open'
                        : 'Closed',
                    },
                    {
                      label: 'Required run',
                      value: verification.data.runId ?? 'Not assigned',
                    },
                    {
                      label: 'Closes',
                      value: verification.data.closesAt
                        ? dateTime(verification.data.closesAt)
                        : 'No close time',
                    },
                  ]}
                />
              </Panel>
            ) : null}
            {attendanceHistory.data?.items.length ? (
              <Panel
                title="Persisted attendance receipts"
                description="Corrections name the current revision as their expected head."
              >
                <ul className="workspace-list">
                  {attendanceHistory.data.items.map((item) => {
                    const participant = participants.data?.items.find(
                      (entry) => entry.id === item.participantId,
                    );
                    const name = participant
                      ? `${participant.givenName} ${participant.familyName}`
                      : item.participantId;
                    return (
                      <li key={item.revisionId}>
                        <StatusBadge>
                          {item.isCurrent ? 'Current' : 'Superseded'}
                        </StatusBadge>
                        <strong>{name}</strong>
                        <small>{item.state}</small>
                        <small>Revision {item.revisionId}</small>
                        <small>{dateTime(item.observedAt)}</small>
                      </li>
                    );
                  })}
                </ul>
              </Panel>
            ) : null}
            <MutationNotice
              error={attendanceMutation.error}
              refreshError={attendanceMutation.refreshError}
              accepted={
                attendanceMutation.result
                  ? `Attendance revision ${attendanceMutation.result.revisionId} recorded as ${attendanceMutation.result.state}.`
                  : undefined
              }
            />
            {attendanceHistory.error ? (
              <Notice tone="attention">
                Current attendance could not be loaded, so corrections are
                unavailable until it is refreshed.
              </Notice>
            ) : null}
            <ClassroomParticipantsPanel
              participants={participants}
              state={state}
              running={running}
              pending={pending}
              hasRun={Boolean(activeRunId)}
              occurrenceId={occurrenceId}
              attendance={attendance}
              currentAttendance={currentAttendance}
              attendanceReady={Boolean(attendanceHistory.data)}
              attendancePending={
                attendanceMutation.pending ? attendanceTarget : undefined
              }
              onAttendanceChange={(id, value) =>
                setAttendance((current) => ({ ...current, [id]: value }))
              }
              verification={verification.data}
              explanations={explanations}
              onExplanationChange={(id, value) =>
                setExplanations((current) => ({ ...current, [id]: value }))
              }
              onDisconnect={(id) => void disconnectParticipantDevice(id)}
              onRecordAttendance={(id) => void recordAttendance(id)}
              onRecordParticipation={(id) => void recordParticipation(id)}
            />
            <PairingCodePanel
              offer={pairingOffer}
              onGenerate={() => void openPairing()}
              disabled={!running || Boolean(pending)}
            />
            <Panel
              title="Share Classroom Connect"
              description="The join code exists only in this page state. Learners open this classroom before entering the pairing code."
              actions={
                joinCode ? (
                  <Inline gap="compact">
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
                    {activeRunId ? (
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() => void copyClassroomEntry()}
                      >
                        Copy classroom entry link
                      </Button>
                    ) : null}
                  </Inline>
                ) : undefined
              }
            >
              <Stack gap="compact">
                <Typography as="p">
                  Learners scan the QR code or open the full join link. They can
                  also open the classroom entry page and enter the pairing code.
                  Sign-in and eligible device selection are still required.
                </Typography>
                <Notice tone="attention">
                  Device policies determine whether personal or registered
                  devices can join. An open connection is not attendance or a
                  learning outcome.
                </Notice>
              </Stack>
            </Panel>
            {state && (state.state === 'running' || state.state === 'ended') ? (
              <SessionConversation
                runId={state.runId}
                live={state.state === 'running'}
              />
            ) : null}
            <Panel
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
                  {running && activeRunId && joinCode && pairingExpiry ? (
                    <>
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() => void copyPresentationLink()}
                      >
                        Copy presentation link
                      </Button>
                      <Button asChild variant="secondary">
                        <Link
                          to={classroomDisplayPath(
                            activeRunId,
                            joinCode,
                            pairingExpiry,
                          )}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          Open presentation window
                        </Link>
                      </Button>
                    </>
                  ) : null}
                </div>
              }
            >
              <div ref={displayRef}>
                <PresentationDisplay title={session.title} state={displayState}>
                  <Stack gap="relaxed">
                    {state ? (
                      <ClassroomPresentationContent state={state} />
                    ) : null}
                    {joinCode && groupedPairingToken ? (
                      <Stack gap="compact">
                        <Typography as="h3" variant="subheading">
                          Join Classroom Connect
                        </Typography>
                        <QRCodePanel
                          title="Classroom join link"
                          state={joinQr}
                          allowed
                        />
                        <Typography as="p" variant="section">
                          {groupedPairingToken}
                        </Typography>
                        <Typography as="p" tone="muted">
                          Scan the QR code or open the classroom entry link on
                          your eligible device before entering the code. Code
                          expires in {pairingRemaining} seconds.
                        </Typography>
                      </Stack>
                    ) : null}
                  </Stack>
                </PresentationDisplay>
              </div>
            </Panel>
            {notice ? <Notice tone="success">{notice}</Notice> : null}
            {error ? (
              <Notice tone="danger" announcement="assertive">
                {error}
              </Notice>
            ) : null}
          </div>
        ) : null}
      </QueryState>
      <ActionDialog {...confirmation.dialog} />
    </PageFrame>
  );
}
