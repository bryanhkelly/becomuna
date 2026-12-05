import {
  Button,
  PageFrame,
  PageHeader,
  WorkspaceNotice,
  WorkspacePanel,
} from '@becomuna/brentwood';
import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { useClassroomState } from '../lib/classroom-state.js';
import { ClassroomVideo } from '../components/classroom-video.js';
import { ClassroomJoinQr } from '../components/classroom-join-qr.js';
import {
  classroomDisplayPairing,
  parseClassroomCode,
} from '../lib/classroom-code.js';
import { useSession } from '../lib/session.js';
import { classroomMediaInFocus } from '../lib/classroom-playback.js';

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
  const activity = state?.activities.find((item) => !item.closedAt);
  const pairingCode = pairing && parseClassroomCode(pairing.code);
  const showPairing =
    !classroom.error &&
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
      <PageHeader
        title="Classroom presentation"
        subtitle="Independent, read-only display of the current classroom activity."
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
        <WorkspaceNotice tone="attention">
          Fullscreen is unavailable in this browser.
        </WorkspaceNotice>
      )}
      <WorkspacePanel title="Shared screen">
        <section
          ref={displayRef}
          aria-label="Classroom presentation"
          style={{
            padding: 'clamp(1rem, 5vw, 4rem)',
            overflow: 'auto',
          }}
        >
          {classroom.error || (!classroom.loading && !state) ? (
            <p>
              Classroom display unavailable. Check the authorized workspace.
            </p>
          ) : !state ? (
            <p>Checking classroom…</p>
          ) : state.state !== 'running' ? (
            <h2>This instructional session has ended.</h2>
          ) : state.playback &&
            classroomMediaInFocus(state.playback, activity) ? (
            <ClassroomVideo
              key={state.playback.assetId}
              runId={state.runId}
              playback={state.playback}
            />
          ) : activity ? (
            <>
              <h2>{activity.title}</h2>
              <p
                style={{
                  whiteSpace: 'pre-wrap',
                  overflowWrap: 'anywhere',
                }}
              >
                {activity.body}
              </p>
              {activity.options.length > 0 && (
                <ol>
                  {activity.options.map((option) => (
                    <li key={option}>{option}</li>
                  ))}
                </ol>
              )}
            </>
          ) : (
            <h2>Ready for the next activity</h2>
          )}
          {showPairing && (
            <div>
              <ClassroomJoinQr code={pairing.code} />
              <p>Pairing code: {pairingCode.pairingToken}</p>
              <p>Ask the facilitator for a new code if pairing expires.</p>
            </div>
          )}
        </section>
      </WorkspacePanel>
    </PageFrame>
  );
}
