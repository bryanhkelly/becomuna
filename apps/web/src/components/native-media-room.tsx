import {
  Button,
  Inline,
  Notice,
  Stack,
  Typography,
  type OnlineMeetingRecordingControl,
} from '@becomuna/brentwood';
import {
  MeetingRoom,
  MeetingRoomPreview,
  type MeetingRoomContent,
  type MeetingRoomControl,
  type MeetingRoomPanel,
  type MeetingRoomPerson,
} from '@becomuna/brentwood/pages';
import { useEffect, useRef, useState, type ReactNode } from 'react';
// Types only: the client itself loads when someone opens a meeting.
import type { Participant, Track } from 'livekit-client';
import {
  mediaControlsFor,
  useNativeMediaRoom,
  type RequestNativeMediaCredential,
} from '../lib/use-native-media-room.js';

function MediaTrack({
  track,
  muted = false,
  label,
}: {
  track: Track;
  muted?: boolean;
  label: string;
}) {
  const media = useRef<HTMLMediaElement | null>(null);
  const kind: string = track.kind;
  useEffect(() => {
    const element = media.current;
    if (!element) return;
    track.attach(element);
    return () => {
      track.detach(element);
    };
  }, [track]);
  const ref = (node: HTMLMediaElement | null) => {
    media.current = node;
  };
  if (kind === 'audio') return <audio ref={ref} autoPlay aria-label={label} />;
  // In a live meeting prerecorded caption files do not apply.
  return (
    <video ref={ref} autoPlay playsInline muted={muted} aria-label={label} />
  );
}

/** The live track of one source, unless it is muted. */
function liveTrack(participant: Participant, source: string) {
  for (const publication of participant.trackPublications.values()) {
    const found: string = publication.source;
    if (found === source && publication.track && !publication.isMuted) {
      return publication.track;
    }
  }
  return undefined;
}

const nameOf = (participant: Participant) => participant.name || 'Guest';

/** One person in a meeting, as Brentwood shows them. */
export function person(
  participant: Participant,
  self: boolean,
): MeetingRoomPerson {
  const name = nameOf(participant);
  const camera = liveTrack(participant, 'camera');
  const screen = liveTrack(participant, 'screen_share');
  return {
    id: participant.identity,
    name,
    self,
    microphoneOn: participant.isMicrophoneEnabled,
    speaking: participant.isSpeaking,
    ...(camera
      ? {
          camera: (
            <MediaTrack
              key={camera.sid}
              track={camera}
              muted
              label={`${name}, camera`}
            />
          ),
        }
      : {}),
    ...(screen
      ? {
          screen: (
            <MediaTrack
              key={screen.sid}
              track={screen}
              muted
              label={`${name}, shared screen`}
            />
          ),
        }
      : {}),
  };
}

/** Everyone else's voice and the sound of what they share. */
function MeetingSound({ participants }: { participants: Participant[] }) {
  return participants.flatMap((participant) =>
    ['microphone', 'screen_share_audio'].flatMap((source) => {
      const track = liveTrack(participant, source);
      return track ? (
        <MediaTrack
          key={`${participant.identity}:${source}:${track.sid ?? ''}`}
          track={track}
          label={`${nameOf(participant)}, sound`}
        />
      ) : (
        []
      );
    }),
  );
}

/** Time in the meeting, such as 12:04 or 1:02:09. */
export function meetingElapsed(milliseconds: number) {
  const seconds = Math.max(0, Math.floor(milliseconds / 1000));
  const two = (value: number) => String(value).padStart(2, '0');
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  return hours
    ? `${hours}:${two(minutes)}:${two(seconds % 60)}`
    : `${minutes}:${two(seconds % 60)}`;
}

function useElapsed(since: number | undefined) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (since === undefined) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [since]);
  return since === undefined ? undefined : meetingElapsed(now - since);
}

/** What the meeting shows besides the people in it. */
export interface MeetingDetails {
  title: string;
  /** When it takes place, in the viewer's own time. */
  when?: string;
  /** The signed-in person's name, for their own picture before joining. */
  name?: string;
  /** People asking to come in, for an organizer. */
  waiting?: {
    people: { id: string; name: string }[];
    onAdmit: (id: string) => void;
    onDeny: (id: string) => void;
  };
  /** The meeting is being recorded; everyone in it is told. */
  recording?: boolean;
  recordingControl?: OnlineMeetingRecordingControl;
  recordingNotice?: ReactNode;
}

/** What a live class adds to the meeting: its activity, its side panels and
 * the viewer's hand. */
export interface MeetingTools {
  /** What everyone looks at together instead of a shared screen. */
  content?: MeetingRoomContent;
  panels?: readonly MeetingRoomPanel[];
  /** The panel open at first. */
  initialPanel?: string;
  /** Where the viewer is, such as in the room. */
  note?: string;
  hand?: MeetingRoomControl;
  /** The media identities of people whose hands are up. */
  hands?: ReadonlySet<string>;
  notice?: ReactNode;
  joinLabel: string;
  leaveLabel: string;
  /** Opens the meeting at once, for someone who just chose to join. */
  openNow?: boolean;
  /** Told when the person chooses to leave. */
  onLeave?: () => void;
}

/** A class's tools as the meeting takes them. */
export function roomTools(tools: MeetingTools) {
  const { content, panels, initialPanel, note, leaveLabel } = tools;
  return {
    leaveLabel,
    ...(content ? { content } : {}),
    ...(panels ? { panels } : {}),
    ...(initialPanel ? { initialPanel } : {}),
    ...(note ? { note } : {}),
  };
}

/** The ways an organizer may start recording, as their event page names them. */
function recordingChoices(control: OnlineMeetingRecordingControl) {
  return [
    ...(control.recordsSelf || control.host
      ? [
          {
            label: control.recordsSelf
              ? 'Record only me'
              : `Record only ${control.host ?? 'the host'}`,
            onSelect: () => control.onStart('host'),
          },
        ]
      : []),
    ...(control.canRecordMeeting
      ? [
          {
            label: 'Record whole meeting',
            onSelect: () => control.onStart('room'),
          },
        ]
      : []),
  ];
}

/**
 * The live meeting of every event, appointment, study group and class: a
 * Join meeting button, the step before joining, then the meeting itself over
 * the whole window. The caller binds the generated SDK join operation and
 * scopes this component to the active occurrence and workspace. Joining is
 * never recorded as attendance. Never pass simulated participants.
 */
export function NativeMediaRoom({
  requestCredential,
  meeting = { title: 'Meeting' },
  tools,
  onActive,
}: {
  requestCredential: RequestNativeMediaCredential;
  meeting?: MeetingDetails;
  tools?: MeetingTools;
  /** Told when the person enters and leaves the meeting. */
  onActive?: (active: boolean) => void;
}) {
  const media = useNativeMediaRoom(requestCredential);
  const { room, phase, participation, busy, preview, devices } = media;
  const elapsed = useElapsed(room ? media.joinedAt : undefined);
  const joined = room !== undefined;
  useEffect(() => {
    onActive?.(joined);
  }, [joined, onActive]);
  const opened = useRef(false);
  const openNow = tools?.openNow ?? false;
  const { open } = media;
  useEffect(() => {
    if (!openNow || opened.current) return;
    opened.current = true;
    void open();
  }, [openNow, open]);
  const notice = media.notice ? (
    <Notice tone="attention">{media.notice}</Notice>
  ) : null;

  if (room && participation) {
    const allowed = mediaControlsFor(participation);
    const local = room.localParticipant;
    const others = [...room.remoteParticipants.values()];
    const disabled = busy || phase !== 'connected';
    const { recordingControl, waiting } = meeting;
    const choices = recordingControl ? recordingChoices(recordingControl) : [];
    // A phone's browser cannot share its screen.
    const shares =
      allowed.screen &&
      typeof navigator.mediaDevices?.getDisplayMedia === 'function';
    const handUp = (participant: Participant) =>
      tools?.hands?.has(participant.identity) ? { handRaised: true } : {};
    return (
      <>
        <MeetingSound participants={others} />
        <MeetingRoom
          title={meeting.title}
          people={[
            {
              ...person(local, true),
              ...(tools?.hand?.on ? { handRaised: true } : {}),
            },
            ...others.map((participant) => ({
              ...person(participant, false),
              ...handUp(participant),
            })),
          ]}
          {...(tools ? roomTools(tools) : {})}
          {...(elapsed ? { elapsed } : {})}
          recording={meeting.recording ?? false}
          reconnecting={phase === 'reconnecting'}
          {...(waiting ? { waiting } : {})}
          notice={
            notice ||
            tools?.notice ||
            !room.canPlaybackAudio ||
            meeting.recordingNotice ? (
              <Stack gap="compact">
                {notice}
                {tools?.notice}
                {meeting.recordingNotice}
                {room.canPlaybackAudio ? null : (
                  <Notice tone="attention">
                    <Inline justify="between">
                      Your browser is holding back the sound.
                      <Button
                        size="sm"
                        onClick={() => void media.enableAudio()}
                      >
                        Turn on sound
                      </Button>
                    </Inline>
                  </Notice>
                )}
              </Stack>
            ) : null
          }
          controls={{
            ...(tools?.hand ? { hand: tools.hand } : {}),
            ...(allowed.microphone
              ? {
                  microphone: {
                    on: local.isMicrophoneEnabled,
                    onChange: () => void media.toggle('microphone'),
                    pending: disabled,
                  },
                }
              : {}),
            ...(allowed.camera
              ? {
                  camera: {
                    on: local.isCameraEnabled,
                    onChange: () => void media.toggle('camera'),
                    pending: disabled,
                  },
                }
              : {}),
            ...(shares
              ? {
                  screen: {
                    on: local.isScreenShareEnabled,
                    onChange: () => void media.toggle('screen'),
                    pending: disabled,
                  },
                }
              : {}),
            ...(recordingControl &&
            (recordingControl.recording || choices.length > 0)
              ? {
                  recording: {
                    on: recordingControl.recording,
                    start: choices,
                    onStop: recordingControl.onStop,
                    pending: recordingControl.pending ?? false,
                  },
                }
              : {}),
          }}
          onLeave={() => {
            void media.leave();
            tools?.onLeave?.();
          }}
        />
      </>
    );
  }

  return (
    <Stack gap="compact">
      {phase === 'idle' ? notice : null}
      <Inline>
        <Button onClick={() => void media.open()}>
          {tools?.joinLabel ?? 'Join meeting'}
        </Button>
      </Inline>
      {phase === 'idle' ? null : (
        <MeetingRoomPreview
          title={meeting.title}
          {...(meeting.when ? { when: meeting.when } : {})}
          name={meeting.name ?? 'You'}
          {...(preview.camera
            ? {
                preview: (
                  <MediaTrack
                    key={preview.camera.sid ?? 'camera'}
                    track={preview.camera}
                    muted
                    label="Your camera"
                  />
                ),
              }
            : {})}
          controls={{
            microphone: {
              on: Boolean(preview.microphone),
              onChange: () => void media.togglePreview('microphone'),
              pending: busy,
            },
            camera: {
              on: Boolean(preview.camera),
              onChange: () => void media.togglePreview('camera'),
              pending: busy,
            },
          }}
          microphones={devices.microphones}
          cameras={devices.cameras}
          microphoneId={
            media.deviceIds.microphone ??
            preview.microphone?.mediaStreamTrack.getSettings().deviceId ??
            ''
          }
          cameraId={
            media.deviceIds.camera ??
            preview.camera?.mediaStreamTrack.getSettings().deviceId ??
            ''
          }
          onMicrophoneChange={(id) => void media.chooseDevice('microphone', id)}
          onCameraChange={(id) => void media.chooseDevice('camera', id)}
          joining={phase === 'connecting'}
          notice={
            notice || meeting.recording ? (
              <Stack gap="compact">
                {meeting.recording ? (
                  <Typography as="p">
                    This meeting is being recorded.
                  </Typography>
                ) : null}
                {notice}
              </Stack>
            ) : null
          }
          onJoin={() => void media.join()}
          onBack={media.close}
        />
      )}
    </Stack>
  );
}
