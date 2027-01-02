import { Button, Notice, QueryState, Typography } from '@becomuna/brentwood';
import { useCallback } from 'react';
import { unwrap } from '../lib/api.js';
import {
  meetingAvailability,
  type MeetingSchedule,
} from '../lib/meeting-availability.js';
import { roomNotOpen } from '../lib/online-class.js';
import { useSessionMeeting } from '../lib/session-meeting.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import type { RequestNativeMediaCredential } from '../lib/use-native-media-room.js';
import { MeetingLaunchButton } from './meeting-launch-button.js';
import { formatDateTimeRange } from '../lib/format.js';
import { useSignedInName } from '../lib/use-signed-in-name.js';
import { MutationNotice } from './mutation-notice.js';
import { useMeetingRecording } from '../lib/use-meeting-recording.js';
import {
  EventRecordingList,
  MeetingRecordingStatus,
  eventVideoRecording,
} from './event-recording.js';
import { NativeMediaRoom } from './native-media-room.js';

/**
 * The class session's online meeting. The canonical status read decides
 * whether the session has a native room, an external meeting or none; the
 * join, provision and detach decisions remain with the API.
 */
export function ClassSessionMeeting({
  occurrenceId,
  schedule,
  title,
  audience = 'staff',
}: {
  occurrenceId: string;
  /** What the live meeting is called. */
  title?: string;
  schedule?: MeetingSchedule;
  audience?: 'learner' | 'staff';
}) {
  const online = schedule
    ? !['not_online', 'staff_only'].includes(
        meetingAvailability(schedule, Date.now(), audience).status,
      )
    : true;
  if (!online) return null;
  return (
    <OnlineMeeting
      occurrenceId={occurrenceId}
      audience={audience}
      {...(schedule ? { schedule } : {})}
      {...(title ? { title } : {})}
    />
  );
}

function OnlineMeeting({
  occurrenceId,
  schedule,
  title,
  audience,
}: {
  title?: string;
  occurrenceId: string;
  schedule?: MeetingSchedule;
  audience: 'learner' | 'staff';
}) {
  const { client, headers } = useScopedSdk();
  const name = useSignedInName();
  const status = useSessionMeeting(occurrenceId, schedule);
  const change = useSdkMutation<unknown>(occurrenceId);
  const requestCredential = useCallback<RequestNativeMediaCredential>(
    async (idempotencyKey, signal) =>
      unwrap(
        await client.POST(
          '/api/v1/class-sessions/{occurrenceId}/native-media-join',
          {
            headers,
            signal,
            params: { path: { occurrenceId } },
            body: { idempotencyKey },
          },
        ),
      ),
    [client, headers, occurrenceId],
  );

  const meeting = status.data;
  const native = meeting?.meetingKind === 'native';
  const recording = useMeetingRecording(
    { kind: 'session', occurrenceId },
    native,
    Boolean(meeting?.canManage),
  );
  const recordingView = eventVideoRecording(recording);

  function provision() {
    void change.execute(
      async () =>
        unwrap(
          await client.POST(
            '/api/v1/class-sessions/{occurrenceId}/native-media',
            { headers, params: { path: { occurrenceId } } },
          ),
        ),
      { intent: `provision:${occurrenceId}`, refresh: [status.refetch] },
    );
  }

  function detach() {
    void change.execute(
      async () =>
        unwrap(
          await client.POST(
            '/api/v1/class-sessions/{occurrenceId}/native-media/detach',
            { headers, params: { path: { occurrenceId } } },
          ),
        ),
      { intent: `detach:${occurrenceId}`, refresh: [status.refetch] },
    );
  }

  return (
    <QueryState
      loading={
        status.loading && !meeting ? 'Loading the online meeting.' : undefined
      }
      error={
        !meeting && status.error instanceof Error
          ? status.error.message
          : undefined
      }
      onRetry={() => void status.refetch()}
    >
      {meeting ? (
        <div className="page-stack">
          {native ? <MeetingRecordingStatus recording={recording} /> : null}
          {meeting.meetingKind === 'native' && meeting.canJoin ? (
            <NativeMediaRoom
              requestCredential={requestCredential}
              meeting={{
                title: title ?? 'Online class',
                name,
                ...(schedule?.startsAt && schedule.endsAt
                  ? {
                      when: formatDateTimeRange(
                        schedule.startsAt,
                        schedule.endsAt,
                      ),
                    }
                  : {}),
                recording: Boolean(recordingView.state),
                ...(recordingView.control
                  ? { recordingControl: recordingView.control }
                  : {}),
                recordingNotice: recordingView.notice,
              }}
            />
          ) : null}
          {meeting.meetingKind === 'native' && !meeting.canJoin ? (
            <Notice tone="info">
              Online video opens when the session is in progress.
            </Notice>
          ) : null}
          {meeting.meetingKind === 'external' ? (
            <MeetingLaunchButton
              occurrenceId={occurrenceId}
              {...(schedule ? { schedule } : {})}
              audience={audience}
            />
          ) : null}
          {audience === 'learner' && meeting.meetingKind === 'none' ? (
            <Typography as="p" variant="caption" tone="muted" role="status">
              {(schedule &&
                meetingAvailability(schedule, Date.now(), audience).message) ||
                roomNotOpen}
            </Typography>
          ) : null}
          {meeting.canManage &&
          meeting.meetingKind === 'none' &&
          meeting.nativeAvailable ? (
            <div className="action-row">
              <Button
                type="button"
                variant="outline"
                loading={change.pending}
                disabled={change.pending}
                onClick={provision}
              >
                Add online video
              </Button>
            </div>
          ) : null}
          {meeting.canManage && meeting.meetingKind === 'native' ? (
            <div className="action-row">
              <Button
                type="button"
                variant="outline"
                loading={change.pending}
                disabled={change.pending}
                onClick={detach}
              >
                Remove online video
              </Button>
            </div>
          ) : null}
          {recording.recordings ? (
            <EventRecordingList
              recordings={recording.recordings}
              pending={recording.change.pending}
              onDownload={recording.download}
            />
          ) : null}
          <MutationNotice
            error={change.error}
            refreshError={change.refreshError}
            accepted={
              change.accepted ? 'The online video setting was saved.' : null
            }
          />
        </div>
      ) : null}
    </QueryState>
  );
}
