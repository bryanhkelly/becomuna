import { Button, Notice, Panel } from '@becomuna/brentwood';
import type { ReactNode } from 'react';
import type { RequestNativeMediaCredential } from '../lib/use-native-media-room.js';
import { NativeMediaRoom } from './native-media-room.js';

export interface EventVideoStatus {
  meetingKind: 'none' | 'external' | 'native';
  canJoin: boolean;
  canManage: boolean;
  nativeAvailable: boolean;
  endsAt: string;
}

/** What the status allows: the room, a waiting notice, or add and remove. */
export function EventVideoPanel({
  video,
  pending,
  onAdd,
  onRemove,
  requestCredential,
  notice,
  now = Date.now(),
}: {
  video: EventVideoStatus;
  pending: boolean;
  onAdd: () => void;
  onRemove: () => void;
  requestCredential: RequestNativeMediaCredential;
  notice?: ReactNode;
  now?: number;
}) {
  const native = video.meetingKind === 'native';
  const canAdd =
    video.canManage && video.meetingKind === 'none' && video.nativeAvailable;
  if (!native && !canAdd) return null;

  return (
    <Panel
      title="Online video"
      {...(video.canManage
        ? {
            description:
              'Video hosted by Becomuna. Invited and registered people join from 15 minutes before the event starts.',
          }
        : {})}
    >
      <div className="page-stack">
        {native && video.canJoin ? (
          <NativeMediaRoom requestCredential={requestCredential} />
        ) : null}
        {native && !video.canJoin ? (
          <Notice tone="info">
            {Date.parse(video.endsAt) <= now
              ? 'This event has ended.'
              : 'Online video opens 15 minutes before the event starts.'}
          </Notice>
        ) : null}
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
        {video.canManage && native ? (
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
