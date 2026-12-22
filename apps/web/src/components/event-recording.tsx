import {
  OnlineMeetingRecordingList,
  OnlineMeetingRecordingStatus,
} from '@becomuna/brentwood';
import { formatDateTime } from '../lib/format.js';
import type { MeetingRecordingControls } from '../lib/use-meeting-recording.js';
import type { EventVideoRecording } from './event-video-panel.js';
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

/** A meeting's recordings, for its organizers. Files are kept 90 days. */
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
    <OnlineMeetingRecordingList
      recordings={recordings.map((item) => ({
        recordingId: item.recordingId,
        state: item.state,
        requestedLabel: formatDateTime(item.requestedAt),
        startedBy: item.startedBy,
        durationMs: item.durationMs,
        keptUntilLabel: item.expiresAt ? formatDateTime(item.expiresAt) : null,
        failure: item.failure,
        mode: item.mode,
        recorded: item.recorded,
      }))}
      pending={pending}
      onDownload={onDownload}
    />
  );
}

/** The recording notice everyone sees (the whole meeting or only its host),
 * the organizer's Record only the host, Record whole meeting or Stop
 * recording commands and their outcome, for the Brentwood meeting pattern. */
export function eventVideoRecording(
  recording: MeetingRecordingControls,
): EventVideoRecording {
  return {
    state: recording.recording
      ? { mode: recording.mode ?? 'room', host: recording.host }
      : null,
    ...(recording.canRecord
      ? {
          control: {
            recording: recording.recording,
            onStart: recording.start,
            onStop: recording.stop,
            host: recording.host,
            recordsSelf: recording.recordsSelf,
            canRecordMeeting: recording.canRecordMeeting,
            pending: recording.change.pending,
          },
        }
      : {}),
    notice: (
      <MutationNotice
        error={recording.change.error}
        refreshError={recording.change.refreshError}
        accepted={null}
      />
    ),
  };
}

/** The recording region alone, where a meeting is shown by another page
 * region, such as a Class Session. */
export function MeetingRecordingStatus({
  recording,
}: {
  recording: MeetingRecordingControls;
}) {
  const view = eventVideoRecording(recording);
  return (
    <OnlineMeetingRecordingStatus
      recording={view.state}
      {...(view.control ? { control: view.control } : {})}
      notice={view.notice}
    />
  );
}
