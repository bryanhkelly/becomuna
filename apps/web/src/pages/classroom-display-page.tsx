import { Button, Notice, PageFrame } from '@becomuna/brentwood';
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

  const displayRef = useRef<HTMLElement>(null);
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

  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <div
        style={{
          display: 'flex',
          justifyContent: 'flex-end',
          marginBottom: '0.75rem',
        }}
      >
        <Button
          type="button"
          variant="secondary"
          onClick={() => void fullscreen()}
        >
          Fullscreen
        </Button>
      </div>
      {fullscreenError && (
        <Notice tone="attention">
          Fullscreen is unavailable in this browser.
        </Notice>
      )}
      <section
        ref={displayRef}
        aria-label="Classroom presentation"
        style={{
          minHeight: '70vh',
          padding: 'clamp(1.25rem, 5vw, 4rem)',
          overflow: 'auto',
        }}
      >
        {error || (!loading && !state) ? (
          <div>
            <p style={{ fontSize: 'clamp(1.25rem, 3vw, 2rem)' }}>
              {pairingToken
                ? 'Classroom display unavailable. Check the pairing code or ask the facilitator for a new presentation link.'
                : 'Classroom display unavailable. Sign in as the facilitator or open the presentation link from the console.'}
            </p>
            <Button type="button" onClick={() => refetch()}>
              Retry connection
            </Button>
          </div>
        ) : loading && !state ? (
          <p style={{ fontSize: 'clamp(1.25rem, 3vw, 2rem)' }}>
            Checking classroom…
          </p>
        ) : state?.state !== 'running' ? (
          <h2 style={{ fontSize: 'clamp(1.5rem, 4vw, 2.75rem)' }}>
            This instructional session has ended.
          </h2>
        ) : (
          <ClassroomPresentationContent
            state={state}
            presentation
            {...(pairingToken ? { pairingToken } : {})}
          />
        )}
        {showPairing && pairingCode && (
          <div
            style={{
              marginTop: 'clamp(2rem, 6vw, 4rem)',
              textAlign: 'center',
            }}
          >
            <h3 style={{ fontSize: 'clamp(1.25rem, 3vw, 2rem)' }}>
              Join on your device
            </h3>
            <ClassroomJoinQr code={pairing.code} />
            <p style={{ fontSize: 'clamp(1rem, 2vw, 1.35rem)' }}>
              Scan to join Classroom Connect. Ask the facilitator for a new code
              if pairing expires.
            </p>
          </div>
        )}
      </section>
    </PageFrame>
  );
}