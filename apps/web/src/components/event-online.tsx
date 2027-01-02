import { OnlineMeetingPanel, OnlineMeetingSettings } from '@becomuna/brentwood';
import type { ReactNode } from 'react';
import type {
  EventMeetingLink,
  EventOnlineMode,
} from '../lib/use-event-online.js';
import type { RequestNativeMediaCredential } from '../lib/use-native-media-room.js';
import type { MeetingDetails } from './native-media-room.js';
import {
  EventVideoPanel,
  type EventVideoRecording,
  type EventVideoStatus,
} from './event-video-panel.js';

/** Who joins an organization event's video, by who can see the event. */
export function eventVideoAudience(visibility: string) {
  if (visibility === 'members') {
    return 'People of the organization, invited and registered people';
  }
  if (visibility === 'public') {
    return 'Invited and registered people, signed in to Becomuna,';
  }
  return 'Invited and registered people';
}

/** What the online meeting is called in the event's facts. */
export function eventOnlineLabel(mode: EventOnlineMode) {
  if (mode === 'native') return 'Becomuna video';
  if (mode === 'link') return 'Meeting link';
  return 'None';
}

/**
 * The event's online meeting on its overview, as the people taking part
 * see it: the video room, its waiting notice or a Join meeting button. An
 * organizer of an event without one is offered to set it up.
 */
export function EventOnlineMeeting({
  mode,
  video,
  link,
  open,
  pending,
  requestCredential,
  meeting,
  onRequestAdmission,
  onSetUp,
  recording,
  notice,
  now,
}: {
  mode: EventOnlineMode;
  video: EventVideoStatus | null;
  link: EventMeetingLink | null;
  /** The event is scheduled and has not ended. */
  open: boolean;
  pending: boolean;
  requestCredential: RequestNativeMediaCredential;
  meeting?: Pick<MeetingDetails, 'title' | 'name' | 'waiting'>;
  onRequestAdmission: () => void;
  /** Absent for people who cannot change the online meeting. */
  onSetUp?: () => void;
  recording?: EventVideoRecording;
  notice?: ReactNode;
  now?: number;
}) {
  if (mode === 'native' && video) {
    return (
      <EventVideoPanel
        video={video}
        pending={pending}
        controls={false}
        onRequestAdmission={onRequestAdmission}
        requestCredential={requestCredential}
        {...(meeting ? { meeting } : {})}
        {...(recording ? { recording } : {})}
        notice={notice}
        {...(now === undefined ? {} : { now })}
      />
    );
  }
  if (mode === 'link' && link?.url) {
    if (!open) return null;
    return <OnlineMeetingPanel meeting={{ kind: 'link', url: link.url }} />;
  }
  if (!onSetUp || !open) return null;
  return <OnlineMeetingPanel meeting={{ kind: 'none' }} onSetUp={onSetUp} />;
}

/**
 * The organizer's settings for how people join the event online: Becomuna
 * video, a link to another video service, or neither; for Becomuna video,
 * the waiting room, recording, the recordings and the people in the meeting.
 */
export function EventOnlineSettings({
  mode,
  video,
  link,
  audience,
  pending,
  onChoose,
  onSetAdmission,
  recording,
  recordings,
  participants,
  meetingHost,
  notice,
}: {
  mode: EventOnlineMode;
  video: EventVideoStatus | null;
  link: EventMeetingLink | null;
  audience: string;
  pending: boolean;
  onChoose: (mode: EventOnlineMode, url?: string) => void;
  onSetAdmission: (required: boolean) => void;
  recording?: EventVideoRecording;
  recordings?: ReactNode;
  participants?: ReactNode;
  /** Who hosts the Becomuna video, for organizers. */
  meetingHost?: ReactNode;
  notice?: ReactNode;
}) {
  const nativeVideo =
    video?.meetingKind === 'external'
      ? 'connected-service'
      : video?.nativeAvailable
        ? 'available'
        : 'organization-off';
  return (
    <OnlineMeetingSettings
      mode={mode}
      linkUrl={link?.url ?? ''}
      nativeVideo={mode === 'native' ? 'available' : nativeVideo}
      canEditLink={link?.canEdit ?? false}
      audience={audience}
      pending={pending}
      onSave={onChoose}
      notice={notice}
      {...(mode === 'native' && video
        ? {
            waitingRoom: {
              required: video.admissionRequired,
              onChange: onSetAdmission,
            },
          }
        : {})}
      recording={recording?.state ?? null}
      {...(recording?.control ? { recordingControl: recording.control } : {})}
      {...(recording?.notice ? { recordingNotice: recording.notice } : {})}
      recordings={recordings}
      participants={participants}
      meetingHost={meetingHost}
    />
  );
}
