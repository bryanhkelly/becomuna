import {
  Button,
  PageFrame,
  PageHeader,
  WorkspaceNotice,
  WorkspacePanel,
} from '@becomuna/brentwood';
import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { createApi, requestId, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import { useSession } from '../lib/session.js';
import { ClassroomVideo } from '../components/classroom-video.js';
import { classroomMediaInFocus } from '../lib/classroom-playback.js';
import {
  classroomCodeFromFragment,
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
  const { context } = useApiContext();
  const { headers } = useSession();
  const client = useMemo(() => createApi(context), [context]);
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
    <WorkspacePanel title={activity.title}>
      <p style={{ whiteSpace: 'pre-wrap' }}>{activity.body}</p>
      {activity.responseId || accepted ? (
        <WorkspaceNotice tone="success">Response recorded.</WorkspaceNotice>
      ) : activity.closedAt ? (
        <WorkspaceNotice tone="info">This activity has closed.</WorkspaceNotice>
      ) : (
        <form
          className="form-stack"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          {activity.options.length > 0 ? (
            <fieldset disabled={Boolean(attempt) || !enabled}>
              <legend>Choose one response</legend>
              {activity.options.map((option) => (
                <label key={option}>
                  <input
                    type="radio"
                    name={activity.id}
                    checked={answer === option}
                    onChange={() => setAnswer(option)}
                  />
                  {option}
                </label>
              ))}
            </fieldset>
          ) : (
            <label>
              Your response
              <textarea
                maxLength={4000}
                value={answer}
                readOnly={Boolean(attempt) || !enabled}
                onChange={(event) => setAnswer(event.target.value)}
              />
            </label>
          )}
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
        <WorkspaceNotice tone="danger" announcement="assertive">
          {error}
        </WorkspaceNotice>
      )}
    </WorkspacePanel>
  );
}

export function ClassroomConnectPage() {
  const { context } = useApiContext();
  const { headers } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const location = useLocation();
  const navigate = useNavigate();
  const [code, setCode] = useState(() =>
    classroomCodeFromFragment(location.hash),
  );
  const [mode, setMode] = useState<'personal' | 'registered'>('personal');
  const [device, setDevice] = useState('');
  const [site, setSite] = useState('');
  const [category, setCategory] = useState('');
  const [attempt, setAttempt] = useState<PairingAttempt>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const parsed = parseClassroomCode(code);
  const remembered = new URLSearchParams(location.search).get('run');
  const runId =
    parsed?.runId ??
    (remembered && isClassroomId(remembered) ? remembered : undefined);
  const classroom = useClassroomState(runId);
  const state = classroom.data?.role === 'learner' ? classroom.data : null;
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
  const contactConfirmed =
    Boolean(connectionId) &&
    heartbeat?.connectionId === connectionId &&
    heartbeat?.confirmed === true;

  useEffect(() => {
    if (!connectionId) return;
    const controller = new AbortController();
    let timer: number | undefined;
    let expiry: number | undefined;
    async function ping() {
      if (!connectionId || controller.signal.aborted) return;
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
        if (!controller.signal.aborted) {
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
        if (!controller.signal.aborted) {
          timer = window.setTimeout(() => void ping(), 15000);
        }
      }
    }
    void ping();
    return () => {
      controller.abort();
      if (timer !== undefined) window.clearTimeout(timer);
      if (expiry !== undefined) window.clearTimeout(expiry);
    };
  }, [client, connectionId, headers]);
  const ready =
    Boolean(parsed && state?.participantId && state.state === 'running') &&
    parsed?.occurrenceId === state?.occurrenceId &&
    !connected &&
    !classroom.error &&
    (mode === 'registered'
      ? isClassroomId(device.trim())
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
      code.trim(),
      state.participantId,
      mode,
      mode === 'registered' ? device.trim() : selectedSite?.id,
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
      } else if (mode === 'registered') {
        unwrap(
          await client.POST('/api/v1/class-runs/{runId}/device-connections', {
            headers,
            params: { path: { runId: parsed.runId } },
            body: { ...common, deviceId: device.trim() },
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
      <WorkspacePanel title="Classroom connection">
        {runId && !state && classroom.loading && <p>Checking classroom…</p>}
        {Boolean(classroom.error) && (
          <WorkspaceNotice tone="attention">
            Classroom state could not be verified. Check your account or
            organization. The application will retry.
          </WorkspaceNotice>
        )}
        {state?.state === 'ended' || state?.state === 'cancelled' ? (
          <WorkspaceNotice tone="info">This session has ended.</WorkspaceNotice>
        ) : connected ? (
          <div className="form-stack">
            <WorkspaceNotice tone="success">
              Your classroom connection is recorded by the server.
            </WorkspaceNotice>
            <p>
              {contactConfirmed
                ? 'Recent device contact confirmed.'
                : 'Checking device contact and policy. Activities are paused until confirmed.'}
            </p>
            <Button
              type="button"
              variant="secondary"
              loading={pending}
              disabled={pending}
              onClick={() => void disconnect()}
            >
              Leave classroom
            </Button>
          </div>
        ) : (
          <form
            className="form-stack"
            onSubmit={(event) => {
              event.preventDefault();
              void connect();
            }}
          >
            <label>
              Classroom join code
              <input
                value={code}
                autoComplete="off"
                spellCheck={false}
                disabled={pending}
                onChange={(event) => setCode(event.target.value)}
              />
            </label>
            <label>
              Device type
              <select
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
              </select>
            </label>
            {mode === 'personal' ? (
              <>
                <label>
                  Learning location
                  <select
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
                  </select>
                </label>
                <label>
                  Personal device
                  <select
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
                  </select>
                </label>
                {state && !sites?.length && (
                  <WorkspaceNotice tone="attention">
                    Personal devices are not authorized by the current room
                    policy. Ask your facilitator for a registered device.
                  </WorkspaceNotice>
                )}
              </>
            ) : (
              <label>
                Registered device ID
                <input
                  value={device}
                  autoComplete="off"
                  spellCheck={false}
                  disabled={pending}
                  onChange={(event) => setDevice(event.target.value)}
                />
              </label>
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
        )}
      </WorkspacePanel>
      {notice && <WorkspaceNotice tone="success">{notice}</WorkspaceNotice>}
      {error && (
        <WorkspaceNotice tone="danger" announcement="assertive">
          {error}
        </WorkspaceNotice>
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
      <WorkspaceNotice tone="info">
        Device pairing is not attendance or enrollment. Activity receipts and
        connection status refresh from the server while this page is open.
      </WorkspaceNotice>
    </PageFrame>
  );
}
