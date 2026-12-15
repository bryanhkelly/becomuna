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
  const pollResults = activity.pollResults ?? [];
  const showPollAggregate =
    pollResults.length > 0 && activity.options.length > 0;
  const pollTotal = showPollAggregate
    ? Math.max(
        1,
        pollResults.reduce((sum, item) => sum + item.count, 0),
      )
    : 0;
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
      {showPollAggregate ? (
        <ul className="workspace-list" aria-label="Poll results">
          {pollResults.map((result) => (
            <li key={result.option}>
              <span>
                {result.option}: {result.count}
              </span>
              <meter min={0} max={pollTotal} value={result.count} />
            </li>
          ))}
        </ul>
      ) : activity.options.length > 0 ? (
        <ol>
          {activity.options.map((option) => (
            <li key={option}>{option}</li>
          ))}
        </ol>
      ) : null}
    </div>
  );
}
