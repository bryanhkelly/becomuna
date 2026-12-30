import {
  meetingAvailability,
  type MeetingSchedule,
} from './meeting-availability.js';

/** What a learner is told when an online class cannot be joined yet. */
export const roomNotOpen =
  'The class time has started, but there is no online room you can join yet. This page keeps checking.';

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
