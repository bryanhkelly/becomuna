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
import {
  classroomCodeFromFragment,
  isClassroomId,
  parseClassroomCode,
} from '../lib/classroom-code.js';

type PairingAttempt = {
  code: string;
  deviceId: string;
  runId: string;
  participantId: string;
  connectionId: string;
  clientId: string;
};

export function ClassroomConnectPage() {
  const { context } = useApiContext();
  const { session, headers } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const location = useLocation();
  const navigate = useNavigate();
  const [code, setCode] = useState(() =>
    classroomCodeFromFragment(location.hash),
  );
  const [device, setDevice] = useState('');
  const [attempt, setAttempt] = useState<PairingAttempt>();
  const [receipt, setReceipt] = useState<{
    connectionId: string;
    runId: string;
  }>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const parsed = parseClassroomCode(code);

  useEffect(() => {
    if (!location.hash) return;
    const incoming = classroomCodeFromFragment(location.hash);
    if (incoming) setCode(incoming);
    void navigate(location.pathname + location.search, { replace: true });
  }, [location.hash, location.pathname, location.search, navigate]);

  async function connect() {
    if (!parsed || !isClassroomId(device.trim()) || !session || pending) return;
    setPending(true);
    setError('');
    setNotice('');
    try {
      const participantPage = unwrap(
        await client.GET('/api/v1/class-sessions/{occurrenceId}/participants', {
          headers,
          params: {
            path: { occurrenceId: parsed.occurrenceId },
            query: { limit: 100 },
          },
        }),
      );
      const own = participantPage.items.filter(
        (item) => item.personId === session.actor.personId,
      );
      if (own.length !== 1 || participantPage.nextCursor) {
        setError(
          'Your unique session participation could not be verified. Ask the facilitator to check your enrollment and workspace.',
        );
        return;
      }
      const participantId = own[0]!.id;
      const same =
        attempt?.code === code.trim() &&
        attempt.deviceId === device.trim() &&
        attempt.participantId === participantId;
      const next =
        same && attempt
          ? attempt
          : {
              code: code.trim(),
              deviceId: device.trim(),
              runId: parsed.runId,
              participantId,
              connectionId: requestId(),
              clientId: requestId(),
            };
      setAttempt(next);
      const result = unwrap(
        await client.POST('/api/v1/class-runs/{runId}/device-connections', {
          headers,
          params: { path: { runId: next.runId } },
          body: {
            participantId: next.participantId,
            connectionId: next.connectionId,
            clientId: next.clientId,
            deviceId: next.deviceId,
            pairingToken: parsed.pairingToken,
          },
        }),
      );
      setReceipt({ connectionId: result.connectionId, runId: result.runId });
      setCode('');
      setAttempt(undefined);
      setNotice('The server accepted your device connection.');
    } catch {
      setError(
        'Connection was not confirmed. Retry the same code and registered device, or ask the facilitator to check the pairing window and your workspace.',
      );
    } finally {
      setPending(false);
    }
  }

  async function disconnect() {
    if (!receipt || pending) return;
    setPending(true);
    setError('');
    try {
      unwrap(
        await client.POST(
          '/api/v1/session-device-connections/{connectionId}/disconnect',
          {
            headers,
            params: { path: { connectionId: receipt.connectionId } },
          },
        ),
      );
      setReceipt(undefined);
      setNotice('The server accepted your disconnect request.');
    } catch {
      setError(
        'Disconnect could not be confirmed. Retry or ask the facilitator to close the run.',
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader
        eyebrow="Learner workspace"
        title="Classroom Connect"
        subtitle="Join an existing facilitator-led session using an authorized registered device."
        actions={
          <Button asChild variant="secondary">
            <Link to="/learning">My Learning</Link>
          </Button>
        }
      />
      <WorkspacePanel
        title={receipt ? 'Connection receipt' : 'Join a classroom'}
      >
        {receipt ? (
          <div className="form-stack">
            <p>
              The pairing command was accepted. This receipt does not establish
              current connectivity, attendance, or completion.
            </p>
            <Button
              type="button"
              variant="secondary"
              loading={pending}
              disabled={pending}
              onClick={() => void disconnect()}
            >
              Disconnect device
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
                type="text"
                value={code}
                autoComplete="off"
                spellCheck={false}
                disabled={pending}
                onChange={(event) => setCode(event.target.value)}
              />
            </label>
            <label>
              Registered device ID
              <input
                type="text"
                value={device}
                autoComplete="off"
                spellCheck={false}
                disabled={pending}
                onChange={(event) => setDevice(event.target.value)}
              />
            </label>
            <p>
              Open the classroom join link or enter the code provided by your
              facilitator. Use your own signed-in learner account and an
              approved registered device in the Class's organization.
            </p>
            <div>
              <Button
                type="submit"
                loading={pending}
                disabled={pending || !parsed || !isClassroomId(device.trim())}
              >
                Connect device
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
      <WorkspaceNotice tone="info">
        Pairing is not enrollment or attendance. Live activities and reconnect
        status are not yet available in this companion; use My Learning for your
        existing learning records.
      </WorkspaceNotice>
    </PageFrame>
  );
}
