import { classroomMediaInFocus } from './classroom-playback.js';
import type { ClassroomState } from './classroom-state.js';

export type ClassActivity = ClassroomState['activities'][number];

/** What the class looks at now: the video being shown, else the newest open
 * activity, else the last one while its results are shown. */
export function classFocus(state: ClassroomState): {
  activity?: ClassActivity;
  video?: NonNullable<ClassroomState['playback']>;
} {
  if (state.state !== 'running') return {};
  const open = state.activities.find((item) => !item.closedAt);
  if (state.playback && classroomMediaInFocus(state.playback, open))
    return { video: state.playback };
  const [latest] = state.activities;
  const activity = open ?? (latest?.resultsShown ? latest : undefined);
  return activity ? { activity } : {};
}

/** The counts of a question, as the class screens show them. */
export const classResults = (activity: ClassActivity) =>
  activity.pollResults.map(({ option, count }) => ({ label: option, count }));

/** Everyone in the video whose hand is up. */
export const handsInVideo = (state: ClassroomState): ReadonlySet<string> =>
  new Set(state.raisedHands.flatMap((hand) => hand.mediaIdentity ?? []));
