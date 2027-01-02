import { SessionConversation } from '../components/internal-messages-panel.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { Button, type ClassroomConnectionState } from '@becomuna/brentwood';
import { ClassroomConnectPage as ClassroomConnectView } from '@becomuna/brentwood/pages';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { requestId, unwrap } from '../lib/api.js';
import { useSession } from '../lib/session.js';
import { LearnerClassRoom } from '../components/learner-class-room.js';
import { ClassroomPollResults } from '../components/classroom-poll-results.js';
import { readClassroomDevice } from '../lib/classroom-device.js';
import { ClassroomVideo } from '../components/classroom-video.js';
import { classroomMediaInFocus } from '../lib/classroom-playback.js';
import {
  classroomCodeFromFragment,
  classroomCodeFromInput,
  classroomPairingForRun,
  isClassroomId,
  parseClassroomCode,
} from '../lib/classroom-code.js';
import { offersOnlineJoin } from '../lib/online-class.js';
import { useOnlineRun } from '../lib/online-join.js';
import {
  type ClassroomState,
  useClassroomState,
} from '../lib/classroom-state.js';

type PairingAttempt = {
  identity: string;
  connectionId: string;
  clientId: string;
};

type ActivityResponse = {
  answer: string;
  attempt?: { responseId: string; submissionId: string; answer: string };
  accepted?: boolean;
  pending?: boolean;
  error?: string;
};

/** Each released activity's private response: one retry identity per answer. */
function useActivityResponses(onAccepted: () => void) {
  const { client, headers } = useScopedSdk();
  const [responses, setResponses] = useState<Record<string, ActivityResponse>>(
    {},
  );
  const update = (id: string, next: Partial<ActivityResponse>) =>
    setResponses((current) => ({
      ...current,
      [id]: { answer: '', ...current[id], ...next },
    }));

  async function submit(
    activity: ClassroomState['activities'][number],
    participantId: string,
    enabled: boolean,
  ) {
    const current = responses[activity.id] ?? { answer: '' };
    if (!enabled || current.pending || current.accepted || activity.responseId)
      return;
    const text = current.answer.trim();
    if (!text) return;
    const next = current.attempt ?? {
      responseId: requestId(),
      submissionId: requestId(),
      answer: text,
    };
    update(activity.id, { attempt: next, pending: true, error: '' });
    try {
      unwrap(
        await client.POST('/api/v1/activity-releases/{releaseId}/responses', {
          headers,
          params: { path: { releaseId: activity.id } },
          body: {
            participantId,
            responseId: next.responseId,
            submissionId: next.submissionId,
            response: { answer: next.answer },
            assisted: false,
          },
        }),
      );
      update(activity.id, { accepted: true, pending: false });
      onAccepted();
    } catch {
      update(activity.id, {
        pending: false,
        error: 'Response not confirmed. Retry the same response while open.',
      });
      onAccepted();
    }
  }

  return { responses, update, submit };
}

export function ClassroomConnectPage() {
  const { scopeKey } = useSession();
  return <ClassroomConnect key={scopeKey} />;
}

function ClassroomConnect() {
  const { client, headers } = useScopedSdk();
  const location = useLocation();
  const navigate = useNavigate();
  const [code, setCode] = useState(() =>
    classroomCodeFromFragment(location.hash),
  );
  const [mode, setMode] = useState<'personal' | 'registered'>('personal');
  // A site-registered device carries its own registration (id and key).
  const [device] = useState(readClassroomDevice);
  const [site, setSite] = useState('');
  const [category, setCategory] = useState('');
  const [attempt, setAttempt] = useState<PairingAttempt>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const normalizedCode = classroomCodeFromInput(code, window.location.origin);
  const fullCode = parseClassroomCode(normalizedCode);
  const remembered = new URLSearchParams(location.search).get('run');
  const runId =
    fullCode?.runId ??
    (remembered && isClassroomId(remembered) ? remembered : undefined);
  const classroom = useClassroomState(runId);
  const state = classroom.data?.role === 'learner' ? classroom.data : null;
  const parsed = classroomPairingForRun(
    normalizedCode || code,
    state
      ? { runId: state.runId, occurrenceId: state.occurrenceId }
      : undefined,
  );
  const sites = state?.sites.filter(
    (item) => item.personalAllowed && item.allowedCategories.length > 0,
  );
  const selectedSite =
    sites?.find((item) => item.id === site) ??
    (sites?.length === 1 ? sites[0] : undefined);
  const selectedCategory = selectedSite?.allowedCategories.includes(category)
    ? category
    : selectedSite?.allowedCategories.length === 1
      ? selectedSite.allowedCategories[0]
      : undefined;
  // Joined with a code: the learner is in the room, with no camera or sound.
  const inRoom = new URLSearchParams(location.search).get('place') === 'room';
  // The connection this page opened opens the class with it.
  const [joinedNow, setJoinedNow] = useState<string>();
  const [inside, setInside] = useState(false);
  const connected = Boolean(state?.connectionId && state.state === 'running');
  const connectionId = connected ? state?.connectionId : undefined;
  const [heartbeat, setHeartbeat] = useState<{
    connectionId: string;
    confirmed: boolean;
  }>();
  const ended = state?.state === 'ended' || state?.state === 'cancelled';
  const contactConfirmed =
    Boolean(connectionId) &&
    heartbeat?.connectionId === connectionId &&
    heartbeat?.confirmed === true;
  const waiting = state?.state === 'running' && !connected ? state : undefined;
  const { data: joinable } = useOnlineRun(waiting?.occurrenceId);
  const online = offersOnlineJoin(joinable?.run, code.trim() !== '');
  const connectionState: ClassroomConnectionState = ended
    ? { kind: 'ended', detail: 'This session has ended.' }
    : classroom.error
      ? {
          kind: 'unavailable',
          detail:
            'Classroom state could not be verified. Check your account or organization. The application will retry.',
        }
      : connected
        ? {
            kind: 'connected',
            roomLabel: 'You are connected to the classroom.',
            observedLabel: contactConfirmed
              ? 'Recent device contact confirmed.'
              : 'Checking device contact and policy. Activities are paused until confirmed.',
          }
        : runId && !state && classroom.loading
          ? { kind: 'checking' }
          : { kind: 'not-connected' };

  // A short network loss must not close the class over somebody.
  const lastJoined = useRef<ClassroomState | undefined>(undefined);
  if (state) lastJoined.current = connected ? state : undefined;
  const joined = state
    ? connected
      ? state
      : undefined
    : classroom.error
      ? lastJoined.current
      : undefined;

  useEffect(() => {
    if (!connectionId) return;
    const controller = new AbortController();
    let timer: number | undefined;
    let expiry: number | undefined;
    let pingPending = false;
    async function ping() {
      if (
        !connectionId ||
        controller.signal.aborted ||
        pingPending ||
        !navigator.onLine
      )
        return;
      pingPending = true;
      if (timer !== undefined) window.clearTimeout(timer);
      try {
        unwrap(
          await client.POST(
            '/api/v1/session-device-connections/{connectionId}/heartbeat',
            {
              headers,
              signal: AbortSignal.any([
                controller.signal,
                AbortSignal.timeout(10000),
              ]),
              params: { path: { connectionId } },
            },
          ),
        );
        if (!controller.signal.aborted && navigator.onLine) {
          setHeartbeat({ connectionId, confirmed: true });
          if (expiry !== undefined) window.clearTimeout(expiry);
          expiry = window.setTimeout(() => {
            if (!controller.signal.aborted) {
              setHeartbeat({ connectionId, confirmed: false });
            }
          }, 45000);
        }
      } catch {
        if (!controller.signal.aborted) {
          setHeartbeat({ connectionId, confirmed: false });
        }
      } finally {
        pingPending = false;
        if (!controller.signal.aborted && navigator.onLine) {
          timer = window.setTimeout(() => void ping(), 15000);
        }
      }
    }
    function recover() {
      if (!document.hidden) void ping();
    }
    function offline() {
      if (timer !== undefined) window.clearTimeout(timer);
      if (connectionId) setHeartbeat({ connectionId, confirmed: false });
    }
    window.addEventListener('online', recover);
    window.addEventListener('offline', offline);
    document.addEventListener('visibilitychange', recover);
    void ping();
    return () => {
      controller.abort();
      if (timer !== undefined) window.clearTimeout(timer);
      if (expiry !== undefined) window.clearTimeout(expiry);
      window.removeEventListener('online', recover);
      window.removeEventListener('offline', offline);
      document.removeEventListener('visibilitychange', recover);
    };
  }, [client, connectionId, headers]);
  const ready =
    Boolean(parsed && state?.participantId && state.state === 'running') &&
    parsed?.occurrenceId === state?.occurrenceId &&
    !connected &&
    !classroom.error &&
    (mode === 'registered'
      ? Boolean(device)
      : Boolean(selectedSite && selectedCategory));

  useEffect(() => {
    if (!location.hash) return;
    const incoming = classroomCodeFromFragment(location.hash);
    if (incoming) setCode(incoming);
    const run = parseClassroomCode(incoming)?.runId;
    void navigate(run ? `${location.pathname}?run=${run}` : location.pathname, {
      replace: true,
    });
  }, [location.hash, location.pathname, navigate]);

  async function connect() {
    if (!ready || !parsed || !state?.participantId || pending) return;
    setPending(true);
    setError('');
    setNotice('');
    const identity = [
      parsed.runId,
      parsed.pairingToken,
      state.participantId,
      mode,
      mode === 'registered' ? device?.deviceId : selectedSite?.id,
      mode === 'personal' ? selectedCategory : '',
    ].join(':');
    const next =
      attempt?.identity === identity
        ? attempt
        : {
            identity,
            connectionId: requestId(),
            clientId: requestId(),
          };
    setAttempt(next);
    try {
      const common = {
        participantId: state.participantId,
        connectionId: next.connectionId,
        clientId: next.clientId,
        pairingToken: parsed.pairingToken,
      };
      let accepted: { connectionId: string };
      if (mode === 'personal' && selectedSite && selectedCategory) {
        accepted = unwrap(
          await client.POST(
            '/api/v1/class-runs/{runId}/personal-device-connections',
            {
              headers,
              params: { path: { runId: parsed.runId } },
              body: {
                ...common,
                siteId: selectedSite.id,
                category: selectedCategory,
              },
            },
          ),
        );
      } else if (mode === 'registered' && device) {
        accepted = unwrap(
          await client.POST('/api/v1/class-runs/{runId}/device-connections', {
            headers,
            params: { path: { runId: parsed.runId } },
            body: {
              ...common,
              deviceId: device.deviceId,
              deviceKey: device.deviceKey,
            },
          }),
        );
      } else {
        return;
      }
      await navigate(`${location.pathname}?run=${parsed.runId}&place=room`, {
        replace: true,
      });
      setJoinedNow(accepted.connectionId);
      setCode('');
      setAttempt(undefined);
      setNotice('Device connection accepted. Checking classroom state.');
      await classroom.refetch();
    } catch {
      setError(
        'Connection was not confirmed. Check the pairing code, device policy and current workspace, then retry.',
      );
      await classroom.refetch();
    } finally {
      setPending(false);
    }
  }

  /** An online class needs no code or device: the learner's enrollment does. */
  async function joinOnline() {
    if (!online || !waiting?.participantId || pending) return;
    setPending(true);
    setError('');
    setNotice('');
    const identity = `online:${waiting.runId}:${waiting.participantId}`;
    // A retry repeats the same join instead of asking for a second one.
    const next =
      attempt?.identity === identity
        ? attempt
        : { identity, connectionId: requestId(), clientId: requestId() };
    setAttempt(next);
    try {
      const accepted = unwrap(
        await client.POST('/api/v1/class-runs/{runId}/online-connections', {
          headers,
          params: { path: { runId: waiting.runId } },
          body: { connectionId: next.connectionId, clientId: next.clientId },
        }),
      );
      if (inRoom)
        await navigate(`${location.pathname}?run=${waiting.runId}`, {
          replace: true,
        });
      setJoinedNow(accepted.connectionId);
      setCode('');
      setAttempt(undefined);
      setNotice('You joined the class.');
    } catch {
      setError(
        'The class could not be joined. It may have ended, or you may already have joined on another device. Try again.',
      );
    } finally {
      await classroom.refetch();
      setPending(false);
    }
  }

  // Join class on the class page is the one choice; it is not asked twice.
  const [arrivedToJoin] = useState(
    (location.state as { join?: boolean } | null)?.join === true,
  );
  const chosen = useRef(arrivedToJoin);
  const canJoinNow = online && Boolean(waiting?.participantId);
  useEffect(() => {
    if (!chosen.current || !canJoinNow) return;
    chosen.current = false;
    void joinOnline();
  });

  async function disconnect() {
    if (!state?.connectionId || pending) return;
    setPending(true);
    setError('');
    try {
      unwrap(
        await client.POST(
          '/api/v1/session-device-connections/{connectionId}/disconnect',
          {
            headers,
            params: { path: { connectionId: state.connectionId } },
          },
        ),
      );
      setCode('');
      setAttempt(undefined);
      setNotice('You are disconnected.');
      // Reloading after leaving must not join again.
      await navigate(location.pathname + location.search, {
        replace: true,
        state: null,
      });
      await classroom.refetch();
    } catch {
      setError(
        'Disconnect could not be confirmed. Retry or ask the facilitator.',
      );
      await classroom.refetch();
    } finally {
      setPending(false);
    }
  }

  const activityResponses = useActivityResponses(
    () => void classroom.refetch(),
  );
  const participantId = state?.participantId;
  const title = 'Live class';

  return (
    <ClassroomConnectView
      frameId="main-content"
      title="Join a facilitator-led classroom and participate on your own device."
      actions={
        <>
          {joined?.connectionId ? (
            <LearnerClassRoom
              key={joined.connectionId}
              state={joined}
              title={title}
              inRoom={inRoom}
              openNow={arrivedToJoin || joinedNow === joined.connectionId}
              current={contactConfirmed && !classroom.error}
              answerOf={(activity) => {
                const answer = activityResponses.responses[activity.id];
                return {
                  value: answer?.answer ?? '',
                  onChange: (value) =>
                    activityResponses.update(activity.id, { answer: value }),
                  onSend: () =>
                    void activityResponses.submit(
                      activity,
                      joined.participantId ?? '',
                      contactConfirmed &&
                        !activity.closedAt &&
                        !classroom.error,
                    ),
                  sent: Boolean(activity.responseId || answer?.accepted),
                  pending: Boolean(answer?.pending),
                  disabled: !contactConfirmed || Boolean(classroom.error),
                  ...(answer?.error && !activity.responseId
                    ? { error: answer.error }
                    : {}),
                };
              }}
              refresh={classroom.refetch}
              onLeave={() => void disconnect()}
              onActive={setInside}
            />
          ) : null}
          <Button asChild variant="secondary">
            <Link to="/learning">My Learning</Link>
          </Button>
        </>
      }
      connection={{
        code,
        onCodeChange: setCode,
        connection: connectionState,
        command: pending
          ? { kind: 'pending' }
          : error
            ? { kind: 'failed', detail: error }
            : notice
              ? { kind: 'accepted', detail: notice }
              : { kind: 'idle' },
        onPair: () => void (online ? joinOnline() : connect()),
        onLeave: () => void disconnect(),
        onRecheck: () => void classroom.refetch(),
        canPair: !ended,
        canLeave: connected,
        disabled: pending,
        ready:
          (online
            ? Boolean(waiting?.participantId) && !classroom.error
            : ready) && !pending,
        codeLabel: runId
          ? 'Pairing code or join link'
          : 'Classroom join link or code',
        ...(online
          ? {
              codeHint:
                joinable?.run?.deliveryMode === 'blended'
                  ? 'Joining online needs no code. In the room, enter the pairing code instead.'
                  : 'This class is online. You can join without a code.',
            }
          : code.trim() && !parsed
            ? {
                codeHint:
                  'Open the classroom link before entering a short pairing code, or paste a complete join link from this Becomuna website.',
              }
            : {}),
        pairLabel: online ? 'Join class' : 'Join classroom',
        leaveLabel: 'Leave classroom',
        ...(online
          ? {}
          : {
              device: {
                mode,
                onModeChange: setMode,
                locations: sites ?? [],
                location: selectedSite?.id ?? '',
                onLocationChange: (id) => {
                  setSite(id);
                  setCategory('');
                },
                categories: selectedSite?.allowedCategories ?? [],
                category: selectedCategory ?? '',
                onCategoryChange: setCategory,
                ...(device ? { registeredDevice: device.label } : {}),
                personalUnavailable: Boolean(state && !sites?.length),
              },
            }),
      }}
      {...(connected &&
      contactConfirmed &&
      state?.playback &&
      classroomMediaInFocus(
        state.playback,
        state.activities.find((activity) => !activity.closedAt),
      )
        ? {
            playback: (
              <ClassroomVideo
                key={state.playback.assetId}
                runId={state.runId}
                playback={state.playback}
              />
            ),
          }
        : {})}
      activities={
        state && participantId
          ? state.activities.map((activity) => {
              const response = activityResponses.responses[activity.id] ?? {
                answer: '',
              };
              const enabled =
                connected &&
                contactConfirmed &&
                !activity.closedAt &&
                !classroom.error;
              return {
                id: activity.id,
                title: activity.title,
                body: activity.body,
                state:
                  activity.responseId || response.accepted
                    ? ('recorded' as const)
                    : activity.closedAt
                      ? ('closed' as const)
                      : ('open' as const),
                ...(activity.options.length
                  ? { options: activity.options }
                  : {}),
                value: response.answer,
                onChange: (answer: string) =>
                  activityResponses.update(activity.id, { answer }),
                onSubmit: () =>
                  void activityResponses.submit(
                    activity,
                    participantId,
                    enabled,
                  ),
                enabled,
                pending: Boolean(response.pending),
                retry: Boolean(response.attempt),
                ...(response.error && !activity.responseId
                  ? { error: response.error }
                  : {}),
                ...(activity.closedAt &&
                activity.pollResults.length > 0 &&
                activity.options.length > 0
                  ? {
                      results: (
                        <ClassroomPollResults results={activity.pollResults} />
                      ),
                    }
                  : {}),
              };
            })
          : []
      }
      {...(state &&
      participantId &&
      !(inside && joined) &&
      (connected || state.state === 'ended')
        ? {
            conversation: (
              <SessionConversation
                runId={state.runId}
                live={connected && contactConfirmed}
              />
            ),
          }
        : {})}
    />
  );
}
