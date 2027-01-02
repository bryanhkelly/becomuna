import {
  Notice,
  Stack,
  type PresentationDisplayState,
} from '@becomuna/brentwood';
import {
  ClassroomDisplayPage as BrentwoodClassroomDisplayPage,
  ClassRoomActivity,
  type MeetingRoomPerson,
} from '@becomuna/brentwood/pages';
import { useEffect, useState, type ReactElement } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { useClassroomState } from '../lib/classroom-state.js';
import { useClassroomPresentationState } from '../lib/classroom-presentation-state.js';
import { useClassroomJoinQr } from '../components/classroom-join-qr.js';
import { RoomScreenVideo } from '../components/room-screen-video.js';
import { ClassroomVideo } from '../components/classroom-video.js';
import {
  classFocus,
  classResults,
  handsInVideo,
} from '../lib/class-activity.js';
import { formatDateTime as dateTime } from '../lib/format.js';
import {
  classroomDisplayPairing,
  parseClassroomCode,
} from '../lib/classroom-code.js';
import { useSession } from '../lib/session.js';
import { useSessionTitle } from '../lib/session-meeting.js';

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

  const [fullscreenError, setFullscreenError] = useState(false);
  const [filled, setFilled] = useState(Boolean(document.fullscreenElement));
  useEffect(() => {
    const change = () => setFilled(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', change);
    return () => document.removeEventListener('fullscreenchange', change);
  }, []);
  const showPairing =
    !error &&
    state?.state === 'running' &&
    pairing &&
    pairing.expiresAt > Date.now() &&
    pairingCode &&
    pairingCode.occurrenceId === state.occurrenceId;

  async function fullscreen() {
    try {
      await document.documentElement.requestFullscreen();
      setFullscreenError(false);
    } catch {
      setFullscreenError(true);
    }
  }

  const title = useSessionTitle(
    classroom.data?.role === 'facilitator'
      ? classroom.data.occurrenceId
      : undefined,
  );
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

  const { activity, video } = state ? classFocus(state) : {};
  const joinQr = useClassroomJoinQr(
    showPairing && pairingCode ? pairing.code : undefined,
  );

  const shown = (people: MeetingRoomPerson[]): ReactElement => {
    const shared = people.find((item) => Boolean(item.screen))?.screen;
    return video && state ? (
      <ClassroomVideo
        key={video.assetId}
        runId={state.runId}
        playback={video}
        presentation
        {...(pairingToken ? { pairingToken } : {})}
      />
    ) : activity ? (
      <ClassRoomActivity
        title={activity.title}
        text={activity.body}
        choices={activity.options}
        results={classResults(activity)}
        closed={Boolean(activity.closedAt)}
        large
      />
    ) : (
      <>
        {shared ?? (
          <ClassRoomActivity title="Nothing is being shown right now." large />
        )}
      </>
    );
  };
  const display = (people: MeetingRoomPerson[]) => (
    <BrentwoodClassroomDisplayPage
      frameId="main-content"
      state={displayState}
      title={title}
      scale="projector"
      onRecheck={refetch}
      {...(filled ? {} : { onFullscreen: () => void fullscreen() })}
      people={people}
      content={{
        label: 'What the class is looking at',
        content: fullscreenError ? (
          <Stack>
            <Notice tone="attention">
              Fullscreen is unavailable in this browser.
            </Notice>
            {shown(people)}
          </Stack>
        ) : (
          shown(people)
        ),
      }}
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
  );
  // The room's code is also what learners scan, so it never opens the video.
  return state?.role === 'facilitator' && state.state === 'running' ? (
    <RoomScreenVideo
      occurrenceId={state.occurrenceId}
      hands={handsInVideo(state)}
    >
      {display}
    </RoomScreenVideo>
  ) : (
    display([])
  );
}
