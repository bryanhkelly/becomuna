import {
  Button,
  Notice,
  PageFrame,
  PageHeader,
  PresentationDisplay,
  Stack,
  Surface,
  Typography,
  type PresentationDisplayState,
} from '@becomuna/brentwood';
import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { useClassroomState } from '../lib/classroom-state.js';
import { useClassroomPresentationState } from '../lib/classroom-presentation-state.js';
import { ClassroomPresentationContent } from '../components/classroom-presentation-content.js';
import { ClassroomJoinQr } from '../components/classroom-join-qr.js';
import {
  classroomDisplayPairing,
  parseClassroomCode,
} from '../lib/classroom-code.js';
import { useSession } from '../lib/session.js';

export function ClassroomDisplayPage() {
  const { runId } = useParams();
  const { scopeKey, session } = useSession();
  return (
    <ClassroomDisplay
      key={`${scopeKey}:${runId ?? ''}`}
      runId={runId}
      authenticated={Boolean(session)}
    />
  );
}

function ClassroomDisplay({
  runId,
  authenticated,
}: {
  runId: string | undefined;
  authenticated: boolean;
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const [pairing, setPairing] = useState(() =>
    classroomDisplayPairing(location.hash, runId ?? ''),
  );
  useEffect(() => {
    if (!location.hash) return;
    setPairing(classroomDisplayPairing(location.hash, runId ?? ''));
    void navigate(location.pathname + location.search, { replace: true });
  }, [location.hash, location.pathname, location.search, navigate, runId]);

  useEffect(() => {
    if (!pairing) return;
    const timer = window.setTimeout(
      () => setPairing(undefined),
      Math.max(0, pairing.expiresAt - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [pairing]);

  const pairingCode = pairing && parseClassroomCode(pairing.code);
  const pairingToken =
    pairingCode && pairingCode.runId === runId
      ? pairingCode.pairingToken
      : undefined;
  const presentation = useClassroomPresentationState(runId, pairingToken);
  const classroom = useClassroomState(authenticated ? runId : undefined);
  const state =
    classroom.data?.role === 'facilitator'
      ? classroom.data
      : presentation.data?.role === 'presentation'
        ? presentation.data
        : undefined;
  const loading =
    (authenticated && classroom.loading) ||
    (pairingToken ? presentation.loading : false);
  const error = pairingToken ? presentation.error : classroom.error;
  const refetch = () => {
    if (authenticated) void classroom.refetch();
    if (pairingToken) void presentation.refetch();
  };

  const displayRef = useRef<HTMLDivElement>(null);
  const [fullscreenError, setFullscreenError] = useState(false);
  const showPairing =
    !error &&
    state?.state === 'running' &&
    pairing &&
    pairing.expiresAt > Date.now() &&
    pairingCode &&
    pairingCode.occurrenceId === state.occurrenceId;

  async function fullscreen() {
    try {
      if (!displayRef.current?.requestFullscreen) throw new Error();
      await displayRef.current.requestFullscreen();
      setFullscreenError(false);
    } catch {
      setFullscreenError(true);
    }
  }

  const displayState: PresentationDisplayState =
    error || (!loading && !state)
      ? {
          kind: 'unavailable',
          detail: pairingToken
            ? 'Classroom display unavailable. Check the pairing code or ask the facilitator for a new presentation link.'
            : 'Classroom display unavailable. Sign in as the facilitator or open the presentation link from the console.',
        }
      : loading && !state
        ? { kind: 'waiting', detail: 'Checking classroom…' }
        : state?.state !== 'running'
          ? { kind: 'ended', detail: 'This instructional session has ended.' }
          : { kind: 'ready' };

  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader
        title="Classroom display"
        subtitle="Watch together. Answer on your own device."
        actions={
          <Button
            type="button"
            variant="secondary"
            onClick={() => void fullscreen()}
          >
            Fullscreen
          </Button>
        }
      />
      {fullscreenError && (
        <Notice tone="attention">
          Fullscreen is unavailable in this browser.
        </Notice>
      )}
      <div ref={displayRef}>
        <Surface tone="plain" padding="relaxed">
          <PresentationDisplay
            title="Classroom presentation"
            state={displayState}
            onRecheck={refetch}
          >
            <Stack gap="section">
              {state ? (
                <ClassroomPresentationContent
                  state={state}
                  presentation
                  {...(pairingToken ? { pairingToken } : {})}
                />
              ) : null}
              {showPairing && pairingCode ? (
                <Stack gap="compact" align="center">
                  <Typography as="h3" variant="section">
                    Join on your device
                  </Typography>
                  <ClassroomJoinQr code={pairing.code} />
                  <Typography as="p" variant="reading">
                    Scan to join Classroom Connect. Ask the facilitator for a
                    new code if pairing expires.
                  </Typography>
                </Stack>
              ) : null}
            </Stack>
          </PresentationDisplay>
        </Surface>
      </div>
    </PageFrame>
  );
}
