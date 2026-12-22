import {
  OnlineMeetingPanel,
  type OnlineMeetingRecordingControl,
  type OnlineMeetingRecordingState,
  type OnlineMeetingView,
  type OnlineMeetingWaitReason,
} from '@becomuna/brentwood';
import type { ReactNode } from 'react';
import type { RequestNativeMediaCredential } from '../lib/use-native-media-room.js';
import { NativeMediaRoom } from './native-media-room.js';

export type EventVideoAdmission =
  'none' | 'waiting' | 'admitted' | 'denied' | 'removed';

export interface EventVideoStatus {
  meetingKind: 'none' | 'external' | 'native';
  canJoin: boolean;
  canManage: boolean;
  nativeAvailable: boolean;
  startsAt: string;
  endsAt: string;
  admissionRequired: boolean;
  admission: EventVideoAdmission;
  participation: 'presenter' | 'participant';
}

const opensBeforeMs = 15 * 60 * 1000;

/** The video opens 15 minutes before the event starts, until it ends. */
export function eventVideoOpen(video: EventVideoStatus, now: number) {
  return (
    Date.parse(video.startsAt) - opensBeforeMs <= now &&
    Date.parse(video.endsAt) > now
  );
}

/** Why someone outside the room cannot join yet. */
export function eventVideoWaitReason(
  video: EventVideoStatus,
  now: number,
): OnlineMeetingWaitReason {
  if (Date.parse(video.endsAt) <= now) return 'ended';
  if (video.admission === 'removed') return 'removed';
  if (video.admission === 'denied') return 'denied';
  if (Date.parse(video.startsAt) - opensBeforeMs > now) return 'opens-later';
  if (video.admissionRequired && video.admission === 'waiting') {
    return 'waiting';
  }
  if (video.admissionRequired) return 'admission-required';
  return 'opens-later';
}

/** What a person gets of the Becomuna video: the room, or why they wait. */
export function eventVideoView(
  video: EventVideoStatus,
  now: number,
): OnlineMeetingView {
  if (video.meetingKind !== 'native') return { kind: 'none' };
  if (video.canJoin) return { kind: 'room' };
  return { kind: 'waiting', reason: eventVideoWaitReason(video, now) };
}

/** Recording, as the event video panel shows it to everyone and organizers. */
export interface EventVideoRecording {
  /** The recording in progress, or none. */
  state: OnlineMeetingRecordingState | null;
  control?: OnlineMeetingRecordingControl;
  notice?: ReactNode;
}

/** The Becomuna video of an event or appointment in the Brentwood meeting
 * panel. The status decides the room, a waiting notice and asking to join;
 * for organizers with `controls`, add, remove, the waiting room and the
 * people in it. */
export function EventVideoPanel({
  video,
  pending,
  onAdd,
  onRemove,
  onRequestAdmission,
  onSetAdmission,
  requestCredential,
  participants,
  recording,
  recordings,
  notice,
  title = 'Online video',
  audience = 'Invited and registered people',
  controls = true,
  now = Date.now(),
}: {
  video: EventVideoStatus;
  pending: boolean;
  onAdd?: () => void;
  onRemove?: () => void;
  /** Absent where the meeting has no waiting room, as for appointments. */
  onRequestAdmission?: () => void;
  onSetAdmission?: (required: boolean) => void;
  requestCredential: RequestNativeMediaCredential;
  participants?: ReactNode;
  recording?: EventVideoRecording;
  /** The meeting's recordings, for those who manage it. */
  recordings?: ReactNode;
  notice?: ReactNode;
  title?: string;
  /** Who joins, as organizers read it. */
  audience?: string;
  /** False where setup lives elsewhere: only the meeting itself is shown. */
  controls?: boolean;
  now?: number;
}) {
  const native = video.meetingKind === 'native';
  const manage = controls && video.canManage;
  const canAdd =
    manage && video.meetingKind === 'none' && video.nativeAvailable;
  if (!native && !canAdd) return null;
  const canAsk =
    onRequestAdmission !== undefined &&
    native &&
    !video.canJoin &&
    !video.canManage &&
    eventVideoOpen(video, now) &&
    video.admissionRequired &&
    video.admission === 'none';

  return (
    <OnlineMeetingPanel
      title={title}
      {...(manage
        ? {
            description: `Video hosted by Becomuna. ${audience} join from 15 minutes before it starts.`,
          }
        : {})}
      meeting={eventVideoView(video, now)}
      room={<NativeMediaRoom requestCredential={requestCredential} />}
      pending={pending}
      recording={recording?.state ?? null}
      {...(recording?.control ? { recordingControl: recording.control } : {})}
      {...(recording?.notice ? { recordingNotice: recording.notice } : {})}
      {...(canAsk ? { onAskToJoin: onRequestAdmission } : {})}
      {...(canAdd && onAdd ? { onAdd } : {})}
      {...(manage && native && onRemove ? { onRemove } : {})}
      {...(manage && native && onSetAdmission
        ? {
            waitingRoom: {
              required: video.admissionRequired,
              onChange: onSetAdmission,
            },
          }
        : {})}
      {...(manage && native && participants ? { participants } : {})}
      {...(video.canManage && native && recordings ? { recordings } : {})}
      notice={notice}
    />
  );
}
