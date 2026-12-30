import { Notice, type PresentationDisplayState } from '@becomuna/brentwood';
import { ClassroomDisplayPage as BrentwoodClassroomDisplayPage } from '@becomuna/brentwood/pages';
import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { useClassroomState } from '../lib/classroom-state.js';
import { useClassroomPresentationState } from '../lib/classroom-presentation-state.js';
import { useClassroomJoinQr } from '../components/classroom-join-qr.js';
import { ClassroomPollResults } from '../components/classroom-poll-results.js';
import { ClassroomVideo } from '../components/classroom-video.js';
import { classroomMediaInFocus } from '../lib/classroom-playback.js';
import { formatDateTime as dateTime } from '../lib/format.js';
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

  const activity =
    state?.state === 'running'
      ? state.activities.find((item) => !item.closedAt)
      : undefined;
  const video =
    state?.state === 'running' &&
    state.playback &&
    classroomMediaInFocus(state.playback, activity)
      ? state.playback
      : undefined;
  const pollResults = activity?.pollResults ?? [];
  const showResults =
    pollResults.length > 0 && Boolean(activity?.options.length);
  const joinQr = useClassroomJoinQr(
    showPairing && pairingCode ? pairing.code : undefined,
  );

  return (
    <div id="main-content" tabIndex={-1} ref={displayRef}>
      {fullscreenError && (
        <Notice tone="attention">
          Fullscreen is unavailable in this browser.
        </Notice>
      )}
      <BrentwoodClassroomDisplayPage
        state={displayState}
        scale="projector"
        onRecheck={refetch}
        onFullscreen={() => void fullscreen()}
        {...(video && state
          ? {
              media: (
                <ClassroomVideo
                  key={video.assetId}
                  runId={state.runId}
                  playback={video}
                  presentation
                  {...(pairingToken ? { pairingToken } : {})}
                />
              ),
            }
          : {})}
        {...(activity && !video
          ? {
              activityTitle: activity.title,
              prompt: {
                text: activity.body,
                ...(showResults ? {} : { choices: activity.options }),
              },
            }
          : {})}
        {...(activity && !video && showResults
          ? {
              results: (
                <ClassroomPollResults results={pollResults} presentation />
              ),
            }
          : {})}
        {...(showPairing && pairing
          ? {
              join: {
                code: pairing.code,
                expiresLabel: dateTime(new Date(pairing.expiresAt)),
                qr: joinQr,
              },
            }
          : {})}
      />
    </div>
  );
}
