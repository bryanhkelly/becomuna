import {
  Button,
  Notice,
  RecordList,
  RecordRow,
  StatusBadge,
} from '@becomuna/brentwood';
import { formatDateTime } from '../lib/format.js';
import type { MeetingRecordingControls } from '../lib/use-meeting-recording.js';
import { MutationNotice } from './mutation-notice.js';

export interface EventRecording {
  recordingId: string;
  state:
    'starting' | 'recording' | 'stopping' | 'available' | 'failed' | 'expired';
  startedBy: string;
  requestedAt: string;
  endedAt: string | null;
  durationMs: number | null;
  sizeBytes: number | null;
  expiresAt: string | null;
  failure: string | null;
  mode: 'room' | 'host';
  recorded: string | null;
}

/** Told to everyone who may join while the meeting is recorded: the whole
 * meeting, or only its host. */
export function EventRecordingNotice({
  mode,
  host,
}: {
  mode: 'room' | 'host' | null;
  host: string | null;
}) {
  if (mode === 'host') {
    return (
      <Notice tone="attention">
        {host ? `${host}, the host,` : 'The host'} is being recorded, with their
        shared screen. Nobody else is recorded. Organizers can see the
        recording.
      </Notice>
    );
  }
  return (
    <Notice tone="attention">
      This meeting is being recorded. Organizers can see the recording. By
      joining or staying, you agree to be recorded.
    </Notice>
  );
}

/** An organizer's Record (only the host, or the whole meeting) or Stop
 * recording commands; nothing for others. */
export function EventRecordingControl({
  recording,
  canRecord,
  canRecordMeeting,
  host,
  recordsSelf,
  pending,
  onStart,
  onStop,
}: {
  recording: boolean;
  canRecord: boolean;
  canRecordMeeting: boolean;
  host: string | null;
  recordsSelf: boolean;
  pending: boolean;
  onStart: (mode: 'room' | 'host') => void;
  onStop: () => void;
}) {
  if (!canRecord) return null;
  if (recording) {
    return (
      <Button
        type="button"
        variant="outline"
        loading={pending}
        disabled={pending}
        onClick={onStop}
      >
        Stop recording
      </Button>
    );
  }
  const hostLabel = recordsSelf
    ? 'Record only me'
    : host
      ? `Record only ${host}`
      : 'Record only the host';
  return (
    <>
      <Button
        type="button"
        variant="outline"
        loading={pending}
        disabled={pending}
        onClick={() => onStart('host')}
      >
        {hostLabel}
      </Button>
      {canRecordMeeting ? (
        <Button
          type="button"
          variant="outline"
          disabled={pending}
          onClick={() => onStart('room')}
        >
          Record whole meeting
        </Button>
      ) : null}
    </>
  );
}

function length(ms: number | null) {
  if (ms === null) return null;
  const minutes = Math.max(1, Math.round(ms / 60_000));
  return minutes === 1 ? '1 minute' : `${minutes} minutes`;
}

function badge(state: EventRecording['state']) {
  switch (state) {
    case 'starting':
    case 'recording':
      return <StatusBadge tone="attention">Recording</StatusBadge>;
    case 'stopping':
      return <StatusBadge tone="info">Saving</StatusBadge>;
    case 'available':
      return <StatusBadge tone="success">Ready</StatusBadge>;
    case 'failed':
      return <StatusBadge tone="danger">Failed</StatusBadge>;
    default:
      return <StatusBadge tone="neutral">Deleted</StatusBadge>;
  }
}

/** An event's recordings, for its organizers. Files are kept 90 days. */
export function EventRecordingList({
  recordings,
  pending,
  onDownload,
}: {
  recordings: EventRecording[];
  pending: boolean;
  onDownload: (recordingId: string) => void;
}) {
  return (
    <RecordList
      label="Recordings"
      headingLevel="h3"
      presentation="plain"
      empty="This meeting has not been recorded."
    >
      {recordings.map((item) => {
        const facts = [
          item.mode === 'host'
            ? `Only ${item.recorded ?? 'the host'}`
            : 'Whole meeting',
          `Started by ${item.startedBy}`,
          length(item.durationMs),
          item.state === 'available' && item.expiresAt
            ? `Kept until ${formatDateTime(item.expiresAt)}`
            : null,
          item.state === 'failed' ? item.failure : null,
        ].filter(Boolean);
        return (
          <RecordRow
            key={item.recordingId}
            title={formatDateTime(item.requestedAt)}
            detail={facts.join(' · ')}
            status={badge(item.state)}
            {...(item.state === 'available'
              ? {
                  actions: (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={pending}
                      onClick={() => onDownload(item.recordingId)}
                    >
                      Download
                    </Button>
                  ),
                }
              : {})}
          />
        );
      })}
    </RecordList>
  );
}

/** The recording notice everyone sees, the organizer's command and its
 * outcome, for the meeting on the event's overview. */
export function EventRecordingStatus({
  recording,
}: {
  recording: MeetingRecordingControls;
}) {
  const control = (
    <EventRecordingControl
      recording={recording.recording}
      canRecord={recording.canRecord}
      canRecordMeeting={recording.canRecordMeeting}
      host={recording.host}
      recordsSelf={recording.recordsSelf}
      pending={recording.change.pending}
      onStart={recording.start}
      onStop={recording.stop}
    />
  );
  return (
    <>
      {recording.recording ? (
        <EventRecordingNotice mode={recording.mode} host={recording.host} />
      ) : null}
      {recording.canRecord ? <div className="action-row">{control}</div> : null}
      <MutationNotice
        error={recording.change.error}
        refreshError={recording.change.refreshError}
        accepted={null}
      />
    </>
  );
}
