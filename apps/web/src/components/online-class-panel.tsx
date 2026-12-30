import { Button, Notice, Panel, Typography } from '@becomuna/brentwood';
import { useCallback, useState } from 'react';
import { requestErrorMessage } from '../lib/api-error.js';
import { formatDateTime } from '../lib/format.js';
import type { MeetingSchedule } from '../lib/meeting-availability.js';
import { onlineClassSession, roomNotOpen } from '../lib/online-class.js';
import { useSessionMeeting } from '../lib/session-meeting.js';
import { useVisibleRefresh } from '../lib/use-visible-refresh.js';
import { useMeetingLaunch } from './meeting-launch-button.js';

/**
 * The learner's way into the class's online session. Join class shows only
 * while the API says this learner can join; before that it says what to expect.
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
  const launch = useMeetingLaunch();
  if (!next) return null;
  const { session } = next;
  const joinable =
    underWay && meeting.data?.canJoin && meeting.data.meetingKind !== 'none';
  return (
    <Panel title="Online class" description={session.title || 'Class session'}>
      {!underWay ? (
        <p>
          Starts {formatDateTime(session.startsAt)}. Join class appears here
          when it begins.
        </p>
      ) : meeting.error != null ? (
        <Notice tone="attention">
          {requestErrorMessage(
            meeting.error,
            'The online room could not be checked.',
          )}
        </Notice>
      ) : !meeting.data ? (
        <Typography as="p" role="status">
          Checking the online room.
        </Typography>
      ) : joinable ? (
        <Button
          type="button"
          loading={launch.pending}
          disabled={launch.pending}
          onClick={() =>
            meeting.data?.meetingKind === 'external'
              ? void launch.join(session.id)
              : onOpenRoom()
          }
        >
          Join class
        </Button>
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
