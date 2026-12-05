import {
  Button,
  PageFrame,
  PageHeader,
  WorkspaceNotice,
  WorkspacePanel,
} from '@becomuna/brentwood';
import { useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useClassroomState } from '../lib/classroom-state.js';
import { ClassroomVideo } from '../components/classroom-video.js';
import { classroomMediaInFocus } from '../lib/classroom-playback.js';

export function ClassroomDisplayPage() {
  const { runId } = useParams();
  const classroom = useClassroomState(runId);
  const displayRef = useRef<HTMLElement>(null);
  const [fullscreenError, setFullscreenError] = useState(false);
  const state =
    classroom.data?.role === 'facilitator' ? classroom.data : undefined;
  const activity = state?.activities.find((item) => !item.closedAt);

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
            background: '#fff',
            color: '#18212f',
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
          ) : state.playback && classroomMediaInFocus(state.playback, activity) ? (
            <ClassroomVideo
              key={state.playback.assetId}
              runId={state.runId}
              playback={state.playback}
            />
          ) : activity ? (
            <>
              <h2 style={{ fontSize: 'clamp(2rem, 5vw, 4rem)' }}>
                {activity.title}
              </h2>
              <p
                style={{
                  fontSize: 'clamp(1.25rem, 3vw, 2.5rem)',
                  whiteSpace: 'pre-wrap',
                  overflowWrap: 'anywhere',
                }}
              >
                {activity.body}
              </p>
              {activity.options.length > 0 && (
                <ol style={{ fontSize: 'clamp(1.25rem, 3vw, 2.5rem)' }}>
                  {activity.options.map((option) => (
                    <li key={option}>{option}</li>
                  ))}
                </ol>
              )}
            </>
          ) : (
            <h2>Ready for the next activity</h2>
          )}
        </section>
      </WorkspacePanel>
    </PageFrame>
  );
}
