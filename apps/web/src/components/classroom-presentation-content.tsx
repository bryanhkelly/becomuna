import { classroomMediaInFocus } from '../lib/classroom-playback.js';
import type { ClassroomState } from '../lib/classroom-state.js';
import { ClassroomPollResults } from './classroom-poll-results.js';
import { ClassroomVideo } from './classroom-video.js';

/** Presentation content deliberately excludes roster, response and staff data. */
export function ClassroomPresentationContent({
  state,
  presentation = false,
  pairingToken,
}: {
  state: ClassroomState;
  presentation?: boolean;
  pairingToken?: string;
}) {
  if (
    state.state !== 'running' ||
    (state.role !== 'facilitator' && state.role !== 'presentation')
  ) {
    return <p>The session is not currently verified as running.</p>;
  }
  const activity = state.activities.find((item) => !item.closedAt);
  if (state.playback && classroomMediaInFocus(state.playback, activity)) {
    return (
      <ClassroomVideo
        key={state.playback.assetId}
        runId={state.runId}
        playback={state.playback}
        presentation={presentation}
        {...(pairingToken ? { pairingToken } : {})}
      />
    );
  }
  if (!activity) {
    return <p>Ready for the next activity.</p>;
  }
  const pollResults = activity.pollResults ?? [];
  const showPollAggregate =
    pollResults.length > 0 && activity.options.length > 0;
  return (
    <div>
      <h3 className="classroom-presentation-title">{activity.title}</h3>
      <p className="classroom-activity-body">{activity.body}</p>
      {showPollAggregate ? (
        <ClassroomPollResults results={pollResults} />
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