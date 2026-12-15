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
    return (
      <p
        style={
          presentation
            ? { fontSize: 'clamp(1.25rem, 3vw, 2rem)' }
            : undefined
        }
      >
        Ready for the next activity.
      </p>
    );
  }
  const pollResults = activity.pollResults ?? [];
  const showPollAggregate =
    pollResults.length > 0 && activity.options.length > 0;
  const titleStyle = presentation
    ? { fontSize: 'clamp(1.5rem, 4vw, 2.75rem)', marginBottom: '0.75rem' }
    : undefined;
  const bodyStyle = {
    whiteSpace: 'pre-wrap' as const,
    overflowWrap: 'anywhere' as const,
    ...(presentation ? { fontSize: 'clamp(1.1rem, 2.5vw, 1.75rem)' } : {}),
  };
  const listStyle = presentation
    ? { fontSize: 'clamp(1.1rem, 2.5vw, 1.75rem)' }
    : undefined;
  return (
    <div>
      <h3 style={titleStyle}>{activity.title}</h3>
      <p style={bodyStyle}>{activity.body}</p>
      {showPollAggregate ? (
        <ClassroomPollResults
          results={pollResults}
          presentation={presentation}
        />
      ) : activity.options.length > 0 ? (
        <ol style={listStyle}>
          {activity.options.map((option) => (
            <li key={option}>{option}</li>
          ))}
        </ol>
      ) : null}
    </div>
  );
}
