import { classroomMediaInFocus } from '../lib/classroom-playback.js';
import type { ClassroomState } from '../lib/classroom-state.js';
import { ClassroomVideo } from './classroom-video.js';

/** Presentation content deliberately excludes roster, response and staff data. */
export function ClassroomPresentationContent({
  state,
}: {
  state: ClassroomState;
}) {
  if (state.state !== 'running' || state.role !== 'facilitator') {
    return <p>The session is not currently verified as running.</p>;
  }
  const activity = state.activities.find((item) => !item.closedAt);
  if (state.playback && classroomMediaInFocus(state.playback, activity)) {
    return (
      <ClassroomVideo
        key={state.playback.assetId}
        runId={state.runId}
        playback={state.playback}
      />
    );
  }
  if (!activity) return <p>Ready for the next activity.</p>;
  return (
    <div>
      <h3>{activity.title}</h3>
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
    </div>
  );
}
