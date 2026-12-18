import { SessionConversation } from '../components/internal-messages-panel.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import {
  Button,
  Field,
  Input,
  PageFrame,
  PageHeader,
  Select,
  Textarea,
  Notice,
  Panel,
  ClassroomConnectionStatus,
  Inline,
  type ClassroomConnectionState,
} from '@becomuna/brentwood';
import { useEffect, useId, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { requestId, unwrap } from '../lib/api.js';
import { useSession } from '../lib/session.js';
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
import {
  type ClassroomState,
  useClassroomState,
} from '../lib/classroom-state.js';

type PairingAttempt = {
  identity: string;
  connectionId: string;
  clientId: string;
};

function LearnerActivity({
  activity,
  participantId,
  enabled,
  onAccepted,
}: {
  activity: ClassroomState['activities'][number];
  participantId: string;
  enabled: boolean;
  onAccepted: () => void;
}) {
  const { client, headers } = useScopedSdk();
  const answerId = useId();
  const [answer, setAnswer] = useState('');
  const [attempt, setAttempt] = useState<{
    responseId: string;
    submissionId: string;
    answer: string;
  }>();
  const [accepted, setAccepted] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  async function submit() {
    if (!enabled || pending || accepted || activity.responseId) return;
    const text = answer.trim();
    if (!text) return;
    const next = attempt ?? {
      responseId: requestId(),
      submissionId: requestId(),
      answer: text,
    };
    setAttempt(next);
    setPending(true);
    setError('');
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
      setAccepted(true);
      onAccepted();
    } catch {
      setError('Response not confirmed. Retry the same response while open.');
      onAccepted();
    } finally {
      setPending(false);
    }
  }

  return (
    <Panel title={activity.title}>
      <p>{activity.body}</p>
      {activity.responseId || accepted ? (
        <Notice tone="success">Response recorded.</Notice>
      ) : activity.closedAt ? (
        <>
          <Notice tone="info">This activity has closed.</Notice>
          {activity.pollResults.length > 0 && activity.options.length > 0 ? (
            <ClassroomPollResults results={activity.pollResults} />
          ) : null}
        </>
      ) : (
        <form
          className="form-stack"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <Field label="Your response" required>
            {activity.options.length > 0 ? (
              <Select
                id={answerId}
                value={answer}
                required
                disabled={Boolean(attempt) || !enabled || pending}
                onChange={(event) => setAnswer(event.target.value)}
              >
                <option value="">Choose one response</option>
                {activity.options.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </Select>
            ) : (
              <Textarea
                id={answerId}
                required
                maxLength={4000}
                value={answer}
                readOnly={Boolean(attempt) || !enabled || pending}
                onChange={(event) => setAnswer(event.target.value)}
              />
            )}
          </Field>
          <div>
            <Button
              type="submit"
              loading={pending}
              disabled={!enabled || pending || !answer.trim()}
            >
              {attempt ? 'Retry response' : 'Submit response'}
            </Button>
          </div>
        </form>
      )}
      {error && !activity.responseId && (
        <Notice tone="danger" announcement="assertive">
          {error}
        </Notice>
      )}
    </Panel>
  );
}

export function ClassroomConnectPage() {
  const { scopeKey } = useSession();
  return <ClassroomConnect key={scopeKey} />;
}

function ClassroomConnect() {
  const fieldId = useId();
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
            roomLabel: 'Your classroom connection is recorded by the server.',
            observedLabel: contactConfirmed
              ? 'Recent device contact confirmed.'
              : 'Checking device contact and policy. Activities are paused until confirmed.',
          }
        : runId && !state && classroom.loading
          ? { kind: 'checking' }
          : { kind: 'not-connected' };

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
      if (mode === 'personal' && selectedSite && selectedCategory) {
        unwrap(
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
        unwrap(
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
      await navigate(`${location.pathname}?run=${parsed.runId}`, {
        replace: true,
      });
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
      setNotice('The server accepted your disconnect request.');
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

  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader
        eyebrow="Learner workspace"
        title="Classroom Connect"
        subtitle="Join a facilitator-led classroom and participate on your own device."
        actions={
          <Button asChild variant="secondary">
            <Link to="/learning">My Learning</Link>
          </Button>
        }
      />
      <ClassroomConnectionStatus
        state={connectionState}
        onRecheck={() => void classroom.refetch()}
        disabled={pending}
      />
      {connected ? (
        <Inline gap="compact">
          <Button
            type="button"
            variant="secondary"
            loading={pending}
            disabled={pending}
            onClick={() => void disconnect()}
          >
            Leave classroom
          </Button>
        </Inline>
      ) : ended ? null : (
        <Panel title="Join a classroom">
          <form
            className="form-stack"
            onSubmit={(event) => {
              event.preventDefault();
              void connect();
            }}
          >
            <Field
              label={
                runId
                  ? 'Pairing code or join link'
                  : 'Classroom join link or code'
              }
            >
              <Input
                id={fieldId + '-code'}
                value={code}
                autoComplete="off"
                spellCheck={false}
                disabled={pending}
                onChange={(event) => setCode(event.target.value)}
              />
            </Field>
            {code.trim() && !parsed && (
              <Notice tone="attention">
                Open the classroom link before entering a short pairing code, or
                paste a complete join link from this Becomuna website.
              </Notice>
            )}
            <Field label="Device type">
              <Select
                id={fieldId + '-mode'}
                value={mode}
                disabled={pending}
                onChange={(event) =>
                  setMode(
                    event.target.value === 'registered'
                      ? 'registered'
                      : 'personal',
                  )
                }
              >
                <option value="personal">My own device</option>
                <option value="registered">Site-registered device</option>
              </Select>
            </Field>
            {mode === 'personal' ? (
              <>
                <Field label="Learning location">
                  <Select
                    id={fieldId + '-site'}
                    value={selectedSite?.id ?? ''}
                    disabled={pending}
                    onChange={(event) => {
                      setSite(event.target.value);
                      setCategory('');
                    }}
                  >
                    <option value="">Choose a location</option>
                    {sites?.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Personal device">
                  <Select
                    id={fieldId + '-category'}
                    value={selectedCategory ?? ''}
                    disabled={pending || !selectedSite}
                    onChange={(event) => setCategory(event.target.value)}
                  >
                    <option value="">Choose a device</option>
                    {selectedSite?.allowedCategories.map((item) => (
                      <option key={item} value={item}>
                        {item}
                      </option>
                    ))}
                  </Select>
                </Field>
                {state && !sites?.length && (
                  <Notice tone="attention">
                    Personal devices are not authorized by the current room
                    policy. Ask your facilitator for a registered device.
                  </Notice>
                )}
              </>
            ) : device ? (
              <Notice tone="info">
                This is the site-registered device {device.label}.
              </Notice>
            ) : (
              <Notice tone="attention">
                This browser is not registered as a classroom device. A site
                device manager registers it in Site settings.
              </Notice>
            )}
            <div>
              <Button
                type="submit"
                loading={pending}
                disabled={!ready || pending}
              >
                Join classroom
              </Button>
            </div>
          </form>
        </Panel>
      )}
      {notice && <Notice tone="success">{notice}</Notice>}
      {error && (
        <Notice tone="danger" announcement="assertive">
          {error}
        </Notice>
      )}
      {connected &&
        contactConfirmed &&
        state?.playback &&
        classroomMediaInFocus(
          state.playback,
          state.activities.find((activity) => !activity.closedAt),
        ) && (
          <ClassroomVideo
            key={state.playback.assetId}
            runId={state.runId}
            playback={state.playback}
          />
        )}
      {state?.participantId && (
        <div className="page-stack">
          {state.activities.map((activity) => (
            <LearnerActivity
              key={activity.id}
              activity={activity}
              participantId={state.participantId!}
              enabled={
                connected &&
                contactConfirmed &&
                !activity.closedAt &&
                !classroom.error
              }
              onAccepted={() => void classroom.refetch()}
            />
          ))}
        </div>
      )}
      {state?.participantId && (connected || state.state === 'ended') ? (
        <SessionConversation
          runId={state.runId}
          live={connected && contactConfirmed}
        />
      ) : null}
      <Notice tone="info">
        Device pairing is not attendance or enrollment. Activity receipts and
        connection status refresh from the server while this page is open.
      </Notice>
    </PageFrame>
  );
}
