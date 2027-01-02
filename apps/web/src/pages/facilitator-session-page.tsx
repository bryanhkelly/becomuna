import { SessionConversation } from '../components/internal-messages-panel.js';
import { formatDateTime as dateTime } from '../lib/format.js';
import { iterateCollection } from '@becomuna/sdk';
import {
  Button,
  type PairingOffer,
  type PresentationDisplayState,
} from '@becomuna/brentwood';
import { FacilitatorSessionPage as FacilitatorSessionView } from '@becomuna/brentwood/pages';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { requestErrorMessage } from '../lib/api-error.js';
import { createApi, requestId, unwrap } from '../lib/api.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { useApiContext } from '../lib/api-context.js';
import { useOrganizationStructure } from '../lib/use-organization-structure.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';
import { commandState, queryView } from '../lib/page-state.js';
import { recordWindow } from '../lib/window-state.js';
import {
  classroomJoinPathForRun,
  classroomJoinUrl,
  classroomDisplayPath,
  createClassroomPairingToken,
} from '../lib/classroom-code.js';
import {
  useClassroomState,
  type ClassroomState,
} from '../lib/classroom-state.js';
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
import { SessionRoomsPanel } from '../components/session-rooms-panel.js';
import { needsAbsenceReason, useSessionRooms } from '../lib/session-rooms.js';
import { teacherTools } from '../components/teacher-class-room.js';
import { ClassSessionMeeting } from '../components/class-session-meeting.js';
import {
  classRecordLink,
  institutionalScopeLink,
} from '../lib/person-record-links.js';
import { messageOf } from '../lib/error-message.js';

const attendanceStates = [
  'present',
  'absent',
  'late',
  'excused',
  'partial',
] as const;

/** How somebody's attendance stands, with the reason when they were away. */
const attendanceNote = (
  mark: { state: string; reason: string | null } | undefined,
) =>
  mark?.reason ? `${mark.state}: ${mark.reason}` : (mark?.state ?? 'Unmarked');

export function FacilitatorSessionPage() {
  const { occurrenceId = '' } = useParams();
  const { scopeKey } = useSession();
  return (
    <SessionByRole
      occurrenceId={occurrenceId}
      key={scopeKey + ':' + occurrenceId}
    />
  );
}

type Rooms = ReturnType<typeof useSessionRooms>;

/** Whoever teaches the session gets the whole console. Whoever runs one of its
 * rooms gets that room, and whoever schedules the class arranges its rooms and
 * staff. A failed rooms read never closes the console. */
function SessionByRole({ occurrenceId }: { occurrenceId: string }) {
  const rooms = useSessionRooms(occurrenceId);
  // Stays on one view for this visit once the first answer is known.
  const view = useRef<'console' | 'rooms' | undefined>(undefined);
  if (rooms.data) view.current = rooms.data.teaches ? 'console' : 'rooms';
  else if (rooms.error != null) view.current ??= 'console';
  if (!view.current)
    return (
      <FacilitatorSessionView
        frameId="main-content"
        title="Instructional session"
        subtitle="Open the session and take attendance."
        state={{ kind: 'loading', message: 'Loading this session.' }}
      />
    );
  return view.current === 'rooms' ? (
    <RoomSession occurrenceId={occurrenceId} rooms={rooms} />
  ) : (
    <FacilitatorSession occurrenceId={occurrenceId} rooms={rooms} />
  );
}

const sessionStates: Record<string, string> = {
  scheduled: 'Not open yet',
  in_progress: 'In progress',
  completed: 'Finished',
  cancelled: 'Cancelled',
};

/** The session for someone who does not teach it: the rooms they run or
 * arrange, and what the rooms tell each other. */
function RoomSession({
  occurrenceId,
  rooms,
}: {
  occurrenceId: string;
  rooms: Rooms;
}) {
  const { data } = rooms;
  const arranges = data?.role === 'lead';
  return (
    <FacilitatorSessionView
      frameId="main-content"
      title={data?.title ?? 'Instructional session'}
      subtitle={
        arranges
          ? 'Choose who teaches this session, who runs each room, and see how the rooms are doing.'
          : 'You run a room for this session. Take attendance here and tell the instructor how the room is doing.'
      }
      actions={
        <Button asChild variant="secondary">
          {arranges ? (
            <Link to={classRecordLink(data.classId).href}>
              Back to the class
            </Link>
          ) : (
            <Link to="/facilitation">Back to sessions and room duties</Link>
          )}
        </Button>
      }
      state={
        data
          ? { kind: 'ready' }
          : queryView(
              { ...rooms, data: undefined },
              'Loading this session.',
              'You no longer run a room in this session, or it could not be loaded.',
            )
      }
      onRetry={() => void rooms.refetch()}
      {...(data
        ? {
            facts: [
              {
                label: 'State',
                value: sessionStates[data.state] ?? data.state,
              },
              { label: 'Starts', value: dateTime(data.startsAt) },
              { label: 'Ends', value: dateTime(data.endsAt) },
              { label: 'Led by', value: data.lead.join(', ') || 'Nobody yet' },
            ],
            ...(arranges
              ? {}
              : {
                  meeting: (
                    <ClassSessionMeeting
                      occurrenceId={occurrenceId}
                      schedule={data}
                      title={data.title}
                    />
                  ),
                }),
            supervision: (
              <>
                <SessionRoomsPanel occurrenceId={occurrenceId} rooms={rooms} />
                <ClassroomSupervisionPanel occurrenceId={occurrenceId} />
              </>
            ),
          }
        : {})}
    />
  );
}

function FacilitatorSession({
  occurrenceId,
  rooms,
}: {
  occurrenceId: string;
  rooms: Rooms;
}) {
  const { context } = useApiContext();
  const { headers, scopeKey, session: account } = useSession();
  const teaches = (account?.workspace.roles ?? []).some((role) =>
    /teacher|instructor|educator/i.test(role),
  );
  const structure = useOrganizationStructure(
    account?.workspace.organizationId || undefined,
  ).data;
  const client = useMemo(() => createApi(context), [context]);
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
  // Starting an online class opens it; nobody has to choose twice.
  const [endProblem, setEndProblem] = useState<string>();
  const [openedHere, setOpenedHere] = useState(false);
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
            {
              revisionId: item.revisionId,
              state: item.state,
              reason: item.reason,
            },
          ]),
      ),
    [attendanceHistory.data],
  );
  const reasonFor = (participantId: string) =>
    explanations[participantId] ??
    currentAttendance.get(participantId)?.reason ??
    '';
  // The server decides whether this person can record attendance now, until
  // when, and whether the session needs its exact run.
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
  const { refetch: rereadHistory } = attendanceHistory;
  const refreshAttendance = useCallback(
    () => void rereadHistory(),
    [rereadHistory],
  );
  const sessionQuery = useSdkQuery(
    `${scopeKey}:staffed-session:${occurrenceId}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/class-sessions/{occurrenceId}', {
          headers,
          signal,
          params: { path: { occurrenceId } },
        }),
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
  const session = sessionQuery.data;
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
  // The gate is part of the key: a plan read before the session loaded
  // (gate off, null) must not stand in for the plan once it is on.
  const activityPlan = useSdkQuery(
    `${scopeKey}:session-activity-plan:${occurrenceId}:${planEditingEnabled ? 'on' : 'off'}`,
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
    const timer = window.setInterval(() => void sessionQuery.refetch(), 15000);
    return () => window.clearInterval(timer);
  }, [running, sessionQuery.refetch]);

  async function showDisplay(element: HTMLElement | null) {
    try {
      if (!element?.requestFullscreen) {
        throw new Error('Fullscreen is unavailable');
      }
      await element.requestFullscreen();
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
      setOpenedHere(true);
      setOpenAttempt(undefined);
      setNotice(`Instructional run ${result.runId} is open.`);
      // Opening adds the Class's active learners as session participants.
      await Promise.all([
        sessionQuery.refetch(),
        participants.refetch(),
        rooms.refetch(),
      ]);
    } catch {
      setError(
        'Run opening was not confirmed. Check the refreshed session or retry the same request.',
      );
      await Promise.all([sessionQuery.refetch(), participants.refetch()]);
    } finally {
      setPending(undefined);
    }
  }

  async function finishSession() {
    if (!activeRunId || !running || pending) return;
    const attempt =
      finishAttempt?.runId === activeRunId
        ? finishAttempt
        : { runId: activeRunId, eventId: requestId(), requestId: requestId() };
    setFinishAttempt(attempt);
    setPending('finish');
    setEndProblem(undefined);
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
      setNotice(`Instructional run ${result.runId} is finished.`);
      await Promise.all([sessionQuery.refetch(), rooms.refetch()]);
    } catch (cause) {
      const problem = requestErrorMessage(
        cause,
        'The class did not end. Try again.',
      );
      setError(problem);
      setEndProblem(problem);
      await sessionQuery.refetch();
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
        'Pairing window opened. Share the join code only with learners in this class.',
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
    // Somebody who was there needs no reason; an absence does.
    const explanation = needsAbsenceReason(state)
      ? reasonFor(participantId).trim()
      : null;
    const runId = verification.data?.requiresVerification
      ? verification.data.runId
      : null;
    if (
      explanation === '' ||
      (verification.data?.requiresVerification && !runId)
    )
      return;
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
                ...(runId ? { runId } : {}),
                ...(explanation ? { explanation } : {}),
              },
            },
          ),
        ),
      {
        intent: JSON.stringify([
          participantId,
          state,
          expectedHead,
          runId,
          explanation,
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
        refresh: [
          attendanceHistory.refetch,
          verification.refetch,
          rooms.refetch,
        ],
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

  // A short network loss must not take the class's tools away.
  const lastState = useRef<ClassroomState | undefined>(undefined);
  if (state) lastState.current = state;
  const live = finished
    ? undefined
    : (state ?? (classroom.error ? lastState.current : undefined));
  const tools =
    live?.state === 'running' && session
      ? teacherTools({
          state: live,
          attendance: {
            people: participants.data?.items ?? [],
            recorded: currentAttendance,
            runId: verification.data?.requiresVerification
              ? verification.data.runId
              : null,
            refresh: async () => {
              await Promise.all([
                attendanceHistory.refetch(),
                verification.refetch(),
                rooms.refetch(),
              ]);
            },
            ...(verification.data?.verificationOpen &&
            attendanceHistory.data &&
            participants.data &&
            !(
              verification.data.requiresVerification && !verification.data.runId
            )
              ? {}
              : { closed: 'Attendance cannot be recorded right now.' }),
          },
          current: running,
          openNow: openedHere,
          ending: pending === 'finish',
          ...(endProblem ? { endProblem } : {}),
          refresh: classroom.refetch,
          onEnd: () => void finishSession(),
        })
      : undefined;

  const openBlocked = (planEditingEnabled && !planReady) || !runReadiness.ready;
  const attendanceBusy = attendanceMutation.pending
    ? attendanceTarget
    : undefined;
  const sessionState = queryView(
    sessionQuery,
    'Loading the authorized session.',
  );

  return (
    <FacilitatorSessionView
      frameId="main-content"
      title={session?.title || 'Instructional session'}
      subtitle="Open and finish the session, release activities, and record participation and attendance."
      actions={
        <Button asChild variant="secondary">
          {teaches && session ? (
            <Link to={`/teaching/classes/${session.classId}?view=schedule`}>
              Back to class schedule
            </Link>
          ) : (
            <Link to="/facilitation">Back to sessions and room duties</Link>
          )}
        </Button>
      }
      state={sessionState}
      onRetry={() => void sessionQuery.refetch()}
      {...(session
        ? {
            meeting: (
              <ClassSessionMeeting
                // Ending the class closes its window.
                key={finished ? 'finished' : 'open'}
                occurrenceId={occurrenceId}
                schedule={session}
                title={session.title || 'Online class'}
                {...(tools ? { tools } : {})}
              />
            ),
            facts: [
              { label: 'State', value: session.state },
              { label: 'Starts', value: dateTime(session.startsAt) },
              { label: 'Ends', value: dateTime(session.endsAt) },
              ...(structure?.multipleOperations === false
                ? []
                : [{ label: 'Operation', value: session.operationId }]),
              ...(verification.data
                ? [
                    {
                      label: 'Attendance',
                      value: verification.data.verificationOpen
                        ? 'Can be recorded and corrected'
                        : verification.data.closesAt &&
                            Date.parse(verification.data.closesAt) <= now
                          ? 'Closed. Ask the office to correct it.'
                          : 'Opens with the session',
                    },
                    ...(verification.data.closesAt
                      ? [
                          {
                            label: 'Attendance closes',
                            value: dateTime(verification.data.closesAt),
                          },
                        ]
                      : []),
                  ]
                : []),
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
            ],
            display: {
              title: session.title,
              state: displayState,
              ...(state
                ? { content: <ClassroomPresentationContent state={state} /> }
                : {}),
              ...(joinCode && groupedPairingToken
                ? {
                    join: {
                      code: groupedPairingToken,
                      qr: joinQr,
                      expiresLabel: `${pairingRemaining} seconds`,
                    },
                  }
                : {}),
              onFullscreen: (element: HTMLElement | null) =>
                void showDisplay(element),
              fullscreenDisabled: !running,
              ...(running && activeRunId && joinCode && pairingExpiry
                ? {
                    onCopyLink: () => void copyPresentationLink(),
                    windowHref: classroomDisplayPath(
                      activeRunId,
                      joinCode,
                      pairingExpiry,
                    ),
                  }
                : {}),
            },
          }
        : {})}
      supervision={
        <>
          <SessionRoomsPanel
            occurrenceId={occurrenceId}
            rooms={rooms}
            onAttendanceRecorded={refreshAttendance}
            onHeld={async () => {
              await Promise.all([
                sessionQuery.refetch(),
                participants.refetch(),
              ]);
            }}
          />
          <ClassroomSupervisionPanel occurrenceId={occurrenceId} />
        </>
      }
      plan={
        <ClassroomSessionPlanPanel
          occurrenceId={occurrenceId}
          enabled={planEditingEnabled}
          onPlanUpdated={() => void activityPlan.refetch()}
        />
      }
      rehearsal={
        <ClassroomRehearsalPanel
          occurrenceId={occurrenceId}
          enabled={planEditingEnabled && planReady}
        />
      }
      run={{
        hasRun: Boolean(activeRunId),
        running,
        ...(pending === 'open' || pending === 'finish' ? { pending } : {}),
        busy: Boolean(pending) && pending !== 'open' && pending !== 'finish',
        retryOpen: Boolean(openAttempt),
        retryFinish: Boolean(finishAttempt),
        ...(openBlocked
          ? {
              openBlockedReason:
                planEditingEnabled && !planReady
                  ? 'Sync the session activity plan before opening the live run.'
                  : (runReadiness.reason ??
                    'The run cannot open until room readiness is confirmed.'),
            }
          : {}),
        onOpen: () => void openSession(),
        onFinish: () => void finishSession(),
      }}
      confirmRun
      {...(state && running
        ? {
            media: (
              <ClassroomMediaControls
                key={state.runId}
                state={state}
                onAccepted={() => classroom.refetch()}
              />
            ),
          }
        : {})}
      prompt={{
        value: {
          title: promptTitle,
          prompt: promptBody,
          kind: promptKind === 'poll' ? 'single' : 'text',
          choices: pollOptions,
        },
        onChange: (draft) => {
          if (draft.title !== promptTitle) setPromptTitle(draft.title);
          if (draft.prompt !== promptBody) setPromptBody(draft.prompt);
          if (draft.choices !== pollOptions) setPollOptions(draft.choices);
          const kind = draft.kind === 'single' ? 'poll' : 'reflection';
          if (kind !== promptKind) setPromptKind(kind);
        },
        command: pending === 'release' ? { kind: 'pending' } : { kind: 'idle' },
        onRelease: () => void releaseActivity(),
        canRelease: running,
        valid: promptKind !== 'poll' || pollValid,
        disabled: Boolean(pending) && pending !== 'release',
        retry: Boolean(releaseAttempt),
      }}
      liveClassroom={
        classroom.error
          ? { kind: 'unavailable' }
          : state
            ? {
                kind: 'ready',
                openConnections: String(
                  state.openConnectionCount ?? 'Unavailable',
                ),
                recentContacts: String(
                  state.connections.filter((item) => item.recentlySeen).length,
                ),
                activities: state.activities.map((activity) => ({
                  id: activity.id,
                  title: activity.title,
                  summary: `${activity.responseCount ?? 0} learners responded · ${activity.closedAt ? 'Closed' : 'Open'}`,
                  open: !activity.closedAt,
                  closePending: pending === 'close:' + activity.id,
                  ...(activity.pollResults.length > 0
                    ? {
                        results: (
                          <ClassroomPollResults
                            results={activity.pollResults}
                            total={Math.max(1, activity.responseCount ?? 0)}
                          />
                        ),
                      }
                    : {}),
                })),
                canClose: running && !pending,
                onClose: (releaseId) => void closeActivity(releaseId),
              }
            : { kind: 'idle' }
      }
      {...(releasedPrompt && participants.data
        ? {
            assistedResponse: (
              <ClassroomAssistedResponse
                key={releasedPrompt.id}
                activity={releasedPrompt}
                participants={participants.data.items}
                enabled={running && !pending && !participants.error}
                onAccepted={() => classroom.refetch()}
              />
            ),
          }
        : {})}
      attendanceReceipts={(attendanceHistory.data?.items ?? []).map((item) => {
        const participant = participants.data?.items.find(
          (entry) => entry.id === item.participantId,
        );
        return {
          id: item.revisionId,
          name: participant
            ? `${participant.givenName} ${participant.familyName}`
            : item.participantId,
          state: item.reason ? `${item.state}: ${item.reason}` : item.state,
          revision: `Revision ${item.revisionId}`,
          observed: dateTime(item.observedAt),
          current: item.isCurrent,
        };
      })}
      {...(attendanceMutation.error != null ||
      attendanceMutation.refreshError != null ||
      attendanceMutation.result
        ? {
            attendanceCommand: commandState(
              attendanceMutation,
              attendanceMutation.result
                ? `Attendance revision ${attendanceMutation.result.revisionId} recorded as ${attendanceMutation.result.state}.`
                : 'Attendance recorded.',
            ),
          }
        : {})}
      attendanceUnavailable={Boolean(attendanceHistory.error)}
      participants={{
        onRetry: () => void participants.refetch(),
        attendanceOptions: [
          { value: 'present', label: 'Present' },
          { value: 'partial', label: 'Partial' },
          { value: 'late', label: 'Late' },
          { value: 'absent', label: 'Absent' },
          { value: 'excused', label: 'Excused' },
        ],
        verification: { open: verification.data?.verificationOpen === true },
        onAttendanceChange: (id, value) =>
          setAttendance((current) => ({ ...current, [id]: value })),
        onExplanationChange: (id, value) =>
          setExplanations((current) => ({ ...current, [id]: value })),
        onRecordAttendance: (id) => void recordAttendance(id),
        onRecordParticipation: (id) => void recordParticipation(id),
        onDisconnect: (id) => void disconnectParticipantDevice(id),
        state: recordWindow(
          participants,
          (data) =>
            data.items.map((participant) => {
              const connections =
                state?.connections.filter(
                  (connection) => connection.participantId === participant.id,
                ) ?? [];
              return {
                id: participant.id,
                name: `${participant.givenName} ${participant.familyName}`,
                reference: `Participant ${participant.id}`,
                ...(state
                  ? {
                      contact: connections.some(
                        (connection) => connection.recentlySeen,
                      )
                        ? 'Recent device contact'
                        : connections.length
                          ? 'Open connection; contact unconfirmed'
                          : 'No open device connection recorded',
                    }
                  : {}),
                connections: connections.map((connection) => ({
                  id: connection.id,
                  label: `${connection.deviceType} device`,
                  pending: pending === 'disconnect:' + connection.id,
                })),
                supportHref: `/sessions/${occurrenceId}/support/${participant.personId}`,
                attendanceStatus: attendanceHistory.data
                  ? attendanceNote(currentAttendance.get(participant.id))
                  : 'Attendance not loaded',
                attendance: attendance[participant.id] ?? '',
                // A correction starts from the reason already on record.
                explanation: reasonFor(participant.id),
                attendancePending: attendanceBusy === participant.id,
                participationPending:
                  pending === `participation:${participant.id}`,
                canRecordAttendance:
                  verification.data?.verificationOpen === true &&
                  !pending &&
                  !attendanceBusy &&
                  Boolean(attendanceHistory.data) &&
                  Boolean(attendance[participant.id]) &&
                  !(
                    (verification.data.requiresVerification &&
                      !verification.data.runId) ||
                    (needsAbsenceReason(attendance[participant.id]) &&
                      !reasonFor(participant.id).trim())
                  ),
                canRecordParticipation: Boolean(activeRunId) && !pending,
                canDisconnect: running && !pending,
                locked: Boolean(pending) || Boolean(attendanceBusy),
              };
            }),
          'Session participants could not be loaded.',
          (data) =>
            data.complete
              ? undefined
              : 'The roster is incomplete. Do not use it to determine total attendance or participation.',
        ),
      }}
      pairing={{
        offer: pairingOffer,
        onGenerate: () => void openPairing(),
        disabled: !running || Boolean(pending),
      }}
      share={
        joinCode
          ? {
              onCopyCode: () => void copyJoinCode(),
              onCopyLink: () => void copyJoinLink(),
              ...(activeRunId
                ? { onCopyEntry: () => void copyClassroomEntry() }
                : {}),
            }
          : {}
      }
      {...(state && (state.state === 'running' || state.state === 'ended')
        ? {
            conversation: (
              <SessionConversation
                runId={state.runId}
                live={state.state === 'running'}
              />
            ),
          }
        : {})}
      {...(notice || error
        ? {
            command: error
              ? { kind: 'failed' as const, detail: error }
              : { kind: 'accepted' as const, detail: notice ?? '' },
          }
        : {})}
    />
  );
}
