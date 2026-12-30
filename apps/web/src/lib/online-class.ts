import type { paths } from '@becomuna/sdk';
import {
  meetingAvailability,
  type MeetingSchedule,
} from './meeting-availability.js';

type OnlineRun =
  paths['/api/v1/class-sessions/{occurrenceId}/online-run']['get']['responses'][200]['content']['application/json']['run'];

/** What a learner is told when an online class cannot be joined yet. */
export const roomNotOpen =
  'The class time has started, but there is nothing online you can join yet. This page keeps checking.';

/** The online session a learner would join: the one under way, else the next. */
export function onlineClassSession<T extends MeetingSchedule>(
  sessions: readonly T[],
  at: number,
): { session: T; status: 'eligible' | 'upcoming' } | undefined {
  const timed = sessions
    .map((session) => ({
      session,
      status: meetingAvailability(session, at, 'learner').status,
    }))
    .sort((a, b) =>
      (a.session.startsAt ?? '').localeCompare(b.session.startsAt ?? ''),
    );
  for (const status of ['eligible', 'upcoming'] as const) {
    const match = timed.find((item) => item.status === status);
    if (match) return { session: match.session, status };
  }
  return undefined;
}

/**
 * Whether to offer joining without a pairing code. A blended class also has a
 * room, so a code entered there means the learner is in it.
 */
export function offersOnlineJoin(
  run: OnlineRun | undefined,
  hasCode: boolean,
): boolean {
  return run?.deliveryMode === 'online_live' || (run != null && !hasCode);
}
