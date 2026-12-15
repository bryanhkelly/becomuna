import { Button, Notice, PageFrame } from '@becomuna/brentwood';
import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { useClassroomState } from '../lib/classroom-state.js';
import { ClassroomPresentationContent } from '../components/classroom-presentation-content.js';
import { ClassroomJoinQr } from '../components/classroom-join-qr.js';
import {
  classroomDisplayPairing,
  parseClassroomCode,
} from '../lib/classroom-code.js';
import { useSession } from '../lib/session.js';

export function ClassroomDisplayPage() {
  const { runId } = useParams();
  const { scopeKey } = useSession();
  return <ClassroomDisplay key={`${scopeKey}:${runId ?? ''}`} runId={runId} />;
}

function ClassroomDisplay({ runId }: { runId: string | undefined }) {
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

  const classroom = useClassroomState(runId);
  const displayRef = useRef<HTMLElement>(null);
  const [fullscreenError, setFullscreenError] = useState(false);
  const state =
    classroom.data?.role === 'facilitator' ? classroom.data : undefined;
  const pairingCode = pairing && parseClassroomCode(pairing.code);
  const showPairing =
    !classroom.error &&
    state?.state === 'running' &&
    state.pairingExpiresAt &&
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
        {classroom.error || (!classroom.loading && !state) ? (
          <div>
            <p style={{ fontSize: 'clamp(1.25rem, 3vw, 2rem)' }}>
              Classroom display unavailable. Check the authorized workspace.
            </p>
            <Button type="button" onClick={() => void classroom.refetch()}>
              Retry connection
            </Button>
          </div>
        ) : !state ? (
          <p style={{ fontSize: 'clamp(1.25rem, 3vw, 2rem)' }}>
            Checking classroom…
          </p>
        ) : state.state !== 'running' ? (
          <h2 style={{ fontSize: 'clamp(1.5rem, 4vw, 2.75rem)' }}>
            This instructional session has ended.
          </h2>
        ) : (
          <ClassroomPresentationContent state={state} presentation />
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