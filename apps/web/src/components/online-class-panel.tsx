import { Button, Inline, Notice, Panel, Typography } from '@becomuna/brentwood';
import { useCallback, useState } from 'react';
import { Link } from 'react-router-dom';
import { requestErrorMessage } from '../lib/api-error.js';
import { classroomJoinPathForRun } from '../lib/classroom-code.js';
import { formatDateTime } from '../lib/format.js';
import type { MeetingSchedule } from '../lib/meeting-availability.js';
import { onlineClassSession, roomNotOpen } from '../lib/online-class.js';
import { useOnlineRun } from '../lib/online-join.js';
import { useSessionMeeting } from '../lib/session-meeting.js';
import { useVisibleRefresh } from '../lib/use-visible-refresh.js';
import { useMeetingLaunch } from './meeting-launch-button.js';

/**
 * The learner's way into the class's online session. Join class shows only
 * while the API says this learner can join: it opens the live class, where
 * activities and chat are, with the video room beside it when there is one. A
 * session that is not being run live has only its video room to join.
 * A class with no online session under way or ahead shows nothing.
 */
export function OnlineClassPanel({
  sessions,
  onOpenRoom,
}: {
  sessions: readonly (MeetingSchedule & {
    id: string;
    title?: string | null;
  })[];
  /** Opens the part of the class that holds its video room. */
  onOpenRoom: () => void;
}) {
  const [now, setNow] = useState(() => Date.now());
  const tick = useCallback(() => {
    setNow(Date.now());
    return Promise.resolve();
  }, []);
  const next = onlineClassSession(sessions, now);
  const underWay = next?.status === 'eligible';
  const boundary = Date.parse(
    (underWay ? next.session.endsAt : next?.session.startsAt) ?? '',
  );
  useVisibleRefresh(next !== undefined, tick, 30_000, boundary);
  const meeting = useSessionMeeting(
    underWay ? next.session.id : undefined,
    next?.session,
  );
  const run = useOnlineRun(
    underWay ? next.session.id : undefined,
    next?.session,
  );
  const launch = useMeetingLaunch();
  if (!next) return null;
  const { session } = next;
  const live = underWay ? run.data?.run : undefined;
  // The room alone is offered only once no live class is known to be open.
  const room =
    underWay &&
    (run.data || run.error != null) &&
    meeting.data?.canJoin &&
    meeting.data.meetingKind !== 'none';
  const failure = run.error ?? meeting.error;
  return (
    <Panel title="Online class" description={session.title || 'Class session'}>
      {!underWay ? (
        <p>
          Starts {formatDateTime(session.startsAt)}. Join class appears here
          when it begins.
        </p>
      ) : live || room ? (
        <Inline>
          {live ? (
            <Button asChild>
              <Link to={classroomJoinPathForRun(live.runId)}>Join class</Link>
            </Button>
          ) : null}
          {room ? (
            <Button
              type="button"
              variant={live ? 'outline' : 'default'}
              loading={launch.pending}
              disabled={launch.pending}
              onClick={() =>
                meeting.data?.meetingKind === 'external'
                  ? void launch.join(session.id)
                  : onOpenRoom()
              }
            >
              {live ? 'Open video' : 'Join class'}
            </Button>
          ) : null}
        </Inline>
      ) : failure != null ? (
        <Notice tone="attention">
          {requestErrorMessage(
            failure,
            'The online class could not be checked.',
          )}
        </Notice>
      ) : !meeting.data || !run.data ? (
        <Typography as="p" role="status">
          Checking the online class.
        </Typography>
      ) : (
        <Typography as="p" role="status">
          {roomNotOpen}
        </Typography>
      )}
      {launch.error ? (
        <Notice tone="danger" announcement="assertive">
          {launch.error}
        </Notice>
      ) : null}
    </Panel>
  );
}
