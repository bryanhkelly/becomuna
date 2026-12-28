import {
  Avatar,
  Button,
  Grid,
  Inline,
  Notice,
  Panel,
  Stack,
  StatusBadge,
  Surface,
  Typography,
} from '@becomuna/brentwood';
import { useEffect, useRef } from 'react';
// Types only: the client itself loads when someone joins a room.
import type { Participant, Track } from 'livekit-client';
import {
  mediaControlsFor,
  useNativeMediaRoom,
  type RequestNativeMediaCredential,
} from '../lib/use-native-media-room.js';

const isKind = (kind: `${Track.Kind}`, expected: 'audio' | 'video') =>
  kind === expected;
const isScreen = (source: `${Track.Source}`) => source === 'screen_share';

function MediaTrack({
  track,
  local,
  label,
}: {
  track: Track;
  local: boolean;
  label: string;
}) {
  const media = useRef<HTMLMediaElement | null>(null);
  useEffect(() => {
    const element = media.current;
    if (!element) return;
    track.attach(element);
    return () => {
      track.detach(element);
    };
  }, [track]);
  // Never attach local microphone/audio publications.
  if (isKind(track.kind, 'audio')) {
    return local ? null : (
      <audio
        ref={(node) => {
          media.current = node;
        }}
        autoPlay
        aria-label={label}
      />
    );
  }
  return (
    // In a real-time room prerecorded caption files do not apply.
    <video
      ref={(node) => {
        media.current = node;
      }}
      autoPlay
      playsInline
      muted={local}
      aria-label={label}
      style={{ width: '100%' }}
    />
  );
}

function ParticipantTile({
  participant,
  local,
  index,
}: {
  participant: Participant;
  local: boolean;
  index: number;
}) {
  const name = local ? 'You' : participant.name || 'Participant ' + index;
  const publications = [...participant.trackPublications.values()].filter(
    (publication) => publication.track && !publication.isMuted,
  );
  const video = publications.filter((publication) =>
    isKind(publication.kind, 'video'),
  );
  return (
    <Surface tone="subtle" padding="standard">
      <Stack gap="compact">
        {video.length ? (
          video.map(
            (publication) =>
              publication.track && (
                <MediaTrack
                  key={publication.trackSid}
                  track={publication.track}
                  local={local}
                  label={
                    name +
                    (isScreen(publication.source) ? ' screen' : ' camera')
                  }
                />
              ),
          )
        ) : (
          <Stack align="center">
            <Avatar name={name} />
            <Typography as="p" variant="caption" tone="muted">
              Camera off
            </Typography>
          </Stack>
        )}
        {!local &&
          publications
            .filter((publication) => isKind(publication.kind, 'audio'))
            .map(
              (publication) =>
                publication.track && (
                  <MediaTrack
                    key={publication.trackSid}
                    track={publication.track}
                    local={false}
                    label={name + ' audio'}
                  />
                ),
            )}
        <Inline justify="between">
          <Typography as="p" variant="subheading">
            {name}
          </Typography>
          <StatusBadge tone="neutral">
            {participant.isMicrophoneEnabled ? 'Microphone on' : 'Muted'}
          </StatusBadge>
        </Inline>
      </Stack>
    </Surface>
  );
}

/** Application composition of existing approved Brentwood controls. The
 * caller binds the generated SDK join operation and scopes this component
 * to the active occurrence/workspace. Never pass simulated participants. */
export function NativeMediaRoom({
  requestCredential,
}: {
  requestCredential: RequestNativeMediaCredential;
}) {
  const {
    room,
    phase,
    participation,
    busy,
    leaving,
    notice,
    join,
    leave,
    toggle,
    enableAudio,
  } = useNativeMediaRoom(requestCredential);
  const local = room?.localParticipant;
  const controls = participation ? mediaControlsFor(participation) : undefined;
  const joined = Boolean(room && local);
  return (
    <Panel title="Online classroom">
      <Stack>
        {notice && <Notice tone="attention">{notice}</Notice>}
        {!joined ? (
          <Stack gap="compact">
            <Typography as="p">
              Your camera and microphone stay off until you choose to enable
              them.
            </Typography>
            <Inline>
              <Button
                onClick={() => void join()}
                loading={phase === 'connecting'}
                disabled={phase === 'connecting' || leaving}
              >
                Join meeting
              </Button>
              {phase === 'connecting' && (
                <Button variant="outline" onClick={() => void leave()}>
                  Cancel
                </Button>
              )}
            </Inline>
          </Stack>
        ) : (
          room &&
          local && (
            <Stack>
              <Inline justify="between">
                <StatusBadge
                  tone={phase === 'reconnecting' ? 'attention' : 'success'}
                >
                  {phase === 'reconnecting'
                    ? 'Reconnecting'
                    : 'Media connected'}
                </StatusBadge>
                <Typography as="p">
                  {room.remoteParticipants.size + 1} connected
                </Typography>
              </Inline>
              <Grid columns={2}>
                <ParticipantTile participant={local} local index={0} />
                {[...room.remoteParticipants.values()].map(
                  (participant, index) => (
                    <ParticipantTile
                      key={participant.identity}
                      participant={participant}
                      local={false}
                      index={index + 1}
                    />
                  ),
                )}
              </Grid>
              <Inline>
                {controls?.microphone && (
                  <Button
                    variant="outline"
                    disabled={busy || phase !== 'connected'}
                    onClick={() => void toggle('microphone')}
                  >
                    {local.isMicrophoneEnabled
                      ? 'Mute microphone'
                      : 'Unmute microphone'}
                  </Button>
                )}
                {controls?.camera && (
                  <Button
                    variant="outline"
                    disabled={busy || phase !== 'connected'}
                    onClick={() => void toggle('camera')}
                  >
                    {local.isCameraEnabled
                      ? 'Turn camera off'
                      : 'Turn camera on'}
                  </Button>
                )}
                {controls?.screen && (
                  <Button
                    variant="outline"
                    disabled={busy || phase !== 'connected'}
                    onClick={() => void toggle('screen')}
                  >
                    {local.isScreenShareEnabled
                      ? 'Stop sharing screen'
                      : 'Share screen'}
                  </Button>
                )}
                {!room.canPlaybackAudio && (
                  <Button variant="outline" onClick={() => void enableAudio()}>
                    Enable meeting audio
                  </Button>
                )}
                <Button variant="outline" onClick={() => void leave()}>
                  Leave meeting
                </Button>
              </Inline>
            </Stack>
          )
        )}
        <Typography as="p" variant="caption" tone="muted">
          A media connection is not recorded attendance.
        </Typography>
      </Stack>
    </Panel>
  );
}
