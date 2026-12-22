import { Button, Field, Notice, Panel, Switch } from '@becomuna/brentwood';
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

/** Why someone outside the room cannot join yet, and what they can do. */
function waitingMessage(video: EventVideoStatus, now: number) {
  if (Date.parse(video.endsAt) <= now) return 'This event has ended.';
  if (video.admission === 'removed') {
    return 'An organizer removed you from this meeting.';
  }
  if (video.admission === 'denied') {
    return 'An organizer did not let you into this meeting.';
  }
  if (Date.parse(video.startsAt) - opensBeforeMs > now) {
    return 'Online video opens 15 minutes before the event starts.';
  }
  if (video.admissionRequired && video.admission === 'waiting') {
    return 'You are in the waiting room. An organizer will let you in.';
  }
  if (video.admissionRequired) {
    return 'An organizer lets people in to this meeting.';
  }
  return 'Online video opens 15 minutes before the event starts.';
}

/** What the status allows: the room, a waiting notice, asking to join, and
 * for organizers add, remove, the waiting room and the people in it. */
export function EventVideoPanel({
  video,
  pending,
  onAdd,
  onRemove,
  onRequestAdmission,
  onSetAdmission,
  requestCredential,
  participants,
  notice,
  audience = 'Invited and registered people',
  controls = true,
  now = Date.now(),
}: {
  video: EventVideoStatus;
  pending: boolean;
  onAdd: () => void;
  onRemove: () => void;
  /** Absent where the meeting has no waiting room, as for appointments. */
  onRequestAdmission?: () => void;
  onSetAdmission?: (required: boolean) => void;
  requestCredential: RequestNativeMediaCredential;
  participants?: ReactNode;
  notice?: ReactNode;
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
  const open =
    Date.parse(video.startsAt) - opensBeforeMs <= now &&
    Date.parse(video.endsAt) > now;
  const canAsk =
    onRequestAdmission !== undefined &&
    native &&
    !video.canJoin &&
    !video.canManage &&
    open &&
    video.admissionRequired &&
    video.admission === 'none';

  return (
    <Panel
      title="Online video"
      {...(manage
        ? {
            description: `Video hosted by Becomuna. ${audience} join from 15 minutes before it starts.`,
          }
        : {})}
    >
      <div className="page-stack">
        {native && video.canJoin ? (
          <NativeMediaRoom requestCredential={requestCredential} />
        ) : null}
        {native && !video.canJoin ? (
          <Notice
            tone={
              video.admission === 'removed' || video.admission === 'denied'
                ? 'attention'
                : 'info'
            }
          >
            {waitingMessage(video, now)}
          </Notice>
        ) : null}
        {canAsk ? (
          <div className="action-row">
            <Button
              type="button"
              loading={pending}
              disabled={pending}
              onClick={onRequestAdmission}
            >
              Ask to join
            </Button>
          </div>
        ) : null}
        {manage && native && onSetAdmission ? (
          <Field
            label="Waiting room"
            description="People wait until an organizer lets them in."
          >
            <Switch
              checked={video.admissionRequired}
              disabled={pending}
              onChange={(event) => onSetAdmission(event.target.checked)}
            />
          </Field>
        ) : null}
        {manage && native ? participants : null}
        {canAdd ? (
          <div className="action-row">
            <Button
              type="button"
              variant="outline"
              loading={pending}
              disabled={pending}
              onClick={onAdd}
            >
              Add online video
            </Button>
          </div>
        ) : null}
        {manage && native ? (
          <div className="action-row">
            <Button
              type="button"
              variant="outline"
              loading={pending}
              disabled={pending}
              onClick={onRemove}
            >
              Remove online video
            </Button>
          </div>
        ) : null}
        {notice}
      </div>
    </Panel>
  );
}
