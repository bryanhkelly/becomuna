import {
  Button,
  Field,
  Input,
  Notice,
  Panel,
  Select,
  Switch,
} from '@becomuna/brentwood';
import { useState, type ReactNode } from 'react';
import type {
  EventMeetingLink,
  EventOnlineMode,
} from '../lib/use-event-online.js';
import type { RequestNativeMediaCredential } from '../lib/use-native-media-room.js';
import { EventVideoPanel, type EventVideoStatus } from './event-video-panel.js';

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

const httpsAddress = /^https:\/\/\S+$/;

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
  onRequestAdmission,
  onSetUp,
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
  onRequestAdmission: () => void;
  /** Absent for people who cannot change the online meeting. */
  onSetUp?: () => void;
  notice?: ReactNode;
  now?: number;
}) {
  if (mode === 'native' && video) {
    return (
      <EventVideoPanel
        video={video}
        pending={pending}
        controls={false}
        onAdd={() => {}}
        onRemove={() => {}}
        onRequestAdmission={onRequestAdmission}
        requestCredential={requestCredential}
        notice={notice}
        {...(now === undefined ? {} : { now })}
      />
    );
  }
  if (mode === 'link' && link?.url) {
    if (!open) return null;
    return (
      <Panel title="Online meeting">
        <div className="action-row">
          <Button asChild variant="secondary">
            <a href={link.url} target="_blank" rel="noopener noreferrer">
              Join meeting
            </a>
          </Button>
        </div>
      </Panel>
    );
  }
  if (!onSetUp || !open) return null;
  return (
    <Panel title="Online meeting">
      <div className="page-stack">
        <p>This event has no online meeting.</p>
        <div className="action-row">
          <Button type="button" variant="outline" onClick={onSetUp}>
            Set up online meeting
          </Button>
        </div>
      </div>
    </Panel>
  );
}

/**
 * The organizer's settings for how people join the event online: Becomuna
 * video, a link to another video service, or neither; for Becomuna video,
 * the waiting room and the people in the meeting.
 */
export function EventOnlineSettings({
  mode,
  video,
  link,
  audience,
  pending,
  onChoose,
  onSetAdmission,
  participants,
  notice,
}: {
  mode: EventOnlineMode;
  video: EventVideoStatus | null;
  link: EventMeetingLink | null;
  audience: string;
  pending: boolean;
  onChoose: (mode: EventOnlineMode, url?: string) => void;
  onSetAdmission: (required: boolean) => void;
  participants?: ReactNode;
  notice?: ReactNode;
}) {
  const savedUrl = link?.url ?? '';
  const [choice, setChoice] = useState<EventOnlineMode>(mode);
  const [url, setUrl] = useState(savedUrl);
  // Follow a saved change, as a fresh read reports it.
  const [seen, setSeen] = useState(`${mode}|${savedUrl}`);
  if (seen !== `${mode}|${savedUrl}`) {
    setSeen(`${mode}|${savedUrl}`);
    setChoice(mode);
    setUrl(savedUrl);
  }

  const otherService = video?.meetingKind === 'external';
  const nativeOffered =
    mode === 'native' || Boolean(video?.nativeAvailable && !otherService);
  const canEditLink = link?.canEdit ?? false;
  const urlValid = httpsAddress.test(url.trim());
  const changed =
    choice !== mode || (choice === 'link' && url.trim() !== savedUrl);
  const ready = changed && (choice !== 'link' || urlValid);

  return (
    <div className="page-stack">
      <Panel
        title="How people join online"
        description="Choose one. People taking part see it on the event's overview."
      >
        <div className="page-stack">
          {otherService ? (
            <Notice tone="info">
              This event has a meeting from a connected service, so Becomuna
              video cannot be added.
            </Notice>
          ) : null}
          <Field
            label="Online meeting"
            {...(nativeOffered
              ? {}
              : {
                  description:
                    "Becomuna video is off for this organization. An organization manager turns it on in the organization's online video settings.",
                })}
          >
            <Select
              value={choice}
              disabled={pending}
              onChange={(event) =>
                setChoice(event.target.value as EventOnlineMode)
              }
            >
              <option value="none">No online meeting</option>
              <option value="native" disabled={!nativeOffered}>
                Becomuna video
              </option>
              <option value="link" disabled={!canEditLink}>
                Link to another video service
              </option>
            </Select>
          </Field>
          {choice === 'link' ? (
            <Field
              label="Meeting address"
              description="The https address from your video service. It is never put in calendar downloads."
              {...(url.trim() && !urlValid
                ? { error: 'Enter an address that starts with https://' }
                : {})}
            >
              <Input
                type="url"
                value={url}
                disabled={pending}
                onChange={(event) => setUrl(event.target.value)}
              />
            </Field>
          ) : null}
          {choice === 'native' && mode !== 'native' ? (
            <p>
              {audience} join from 15 minutes before the event starts, until it
              ends.
            </p>
          ) : null}
          <div className="action-row">
            <Button
              type="button"
              loading={pending}
              disabled={pending || !ready}
              onClick={() =>
                onChoose(choice, choice === 'link' ? url.trim() : undefined)
              }
            >
              Save
            </Button>
          </div>
          {notice}
        </div>
      </Panel>
      {mode === 'native' && video ? (
        <Panel
          title="Becomuna video"
          description={`${audience} join from 15 minutes before the event starts, until it ends. Organizers present.`}
        >
          <div className="page-stack">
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
            {participants}
          </div>
        </Panel>
      ) : null}
    </div>
  );
}
