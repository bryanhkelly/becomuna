import { OnlineMeetingRecordingList } from '@becomuna/brentwood';
import { formatDateTime } from '../lib/format.js';
import type { EventRecordingControls } from '../lib/use-event-recording.js';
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
    <OnlineMeetingRecordingList
      recordings={recordings.map((item) => ({
        recordingId: item.recordingId,
        state: item.state,
        requestedLabel: formatDateTime(item.requestedAt),
        startedBy: item.startedBy,
        durationMs: item.durationMs,
        keptUntilLabel: item.expiresAt ? formatDateTime(item.expiresAt) : null,
        failure: item.failure,
      }))}
      pending={pending}
      onDownload={onDownload}
    />
  );
}

/** The recording notice everyone sees, the organizer's Record or Stop
 * recording command and its outcome, for the Brentwood meeting pattern. */
export function eventVideoRecording(
  recording: EventRecordingControls,
): EventVideoRecording {
  return {
    recording: recording.recording,
    ...(recording.canRecord
      ? {
          control: {
            recording: recording.recording,
            onStart: recording.start,
            onStop: recording.stop,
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
