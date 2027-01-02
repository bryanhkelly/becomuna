import { useEffect, useRef, useState } from 'react';
import type {
  LocalAudioTrack,
  LocalTrack,
  LocalVideoTrack,
  Room,
} from 'livekit-client';

export type NativeMediaParticipation = 'viewer' | 'participant' | 'presenter';
export interface NativeMediaCredential {
  connectionId: string;
  participation: NativeMediaParticipation;
  serverUrl: string;
  participantToken: string;
  expiresAt: string;
}
export type RequestNativeMediaCredential = (
  idempotencyKey: string,
  signal: AbortSignal,
) => Promise<NativeMediaCredential>;

type Phase = 'idle' | 'preview' | 'connecting' | 'connected' | 'reconnecting';
type Control = 'camera' | 'microphone' | 'screen';
interface Attempt {
  abort: AbortController;
  room?: Room;
  participation?: NativeMediaParticipation;
}

export function mediaControlsFor(participation: NativeMediaParticipation) {
  return {
    camera: participation !== 'viewer',
    microphone: participation !== 'viewer',
    screen: participation === 'presenter',
  };
}

/** Never accept an insecure media URL or stale credential. Token stays in
 * the join call, not in browser storage, state, routes or diagnostics. */
export function validateNativeMediaCredential(
  credential: NativeMediaCredential,
  now = Date.now(),
) {
  const url = new URL(credential.serverUrl);
  if (
    url.protocol !== 'wss:' ||
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash ||
    !credential.participantToken ||
    !Number.isFinite(Date.parse(credential.expiresAt)) ||
    Date.parse(credential.expiresAt) <= now ||
    !['viewer', 'participant', 'presenter'].includes(credential.participation)
  ) {
    throw new Error('Meeting credential unavailable');
  }
}

function isCamera(track: LocalTrack): track is LocalVideoTrack {
  const kind: string = track.kind;
  return kind === 'video';
}

async function release(attempt: Attempt) {
  attempt.abort.abort();
  if (!attempt.room) return;
  attempt.room.removeAllListeners();
  // Dispose stops the local publications, disconnects and removes SDK listeners.
  await attempt.room.dispose();
}

/** What a person brings into the meeting, chosen before they join. */
type Captured = Partial<{
  microphone: LocalAudioTrack;
  camera: LocalVideoTrack;
}>;
type CaptureControl = 'camera' | 'microphone';
export interface MediaDevice {
  id: string;
  label: string;
}

const blocked =
  'Your browser did not turn on your camera or microphone. Allow them for this site, or join without them.';

/** Session scope belongs to the parent: remount on occurrence/workspace change.
 * The browser asks for the camera and microphone when the person opens the
 * meeting; nobody else sees or hears them until they join. */
export function useNativeMediaRoom(
  requestCredential: RequestNativeMediaCredential,
) {
  const active = useRef<Attempt | undefined>(undefined);
  const retryKey = useRef<string | undefined>(undefined);
  const pendingControl = useRef(false);
  // Changes whenever the preview opens or closes, so late captures are dropped.
  const previewing = useRef<object | undefined>(undefined);
  const captured = useRef<Captured>({});
  const deviceIds = useRef<Partial<Record<CaptureControl, string>>>({});
  const [phase, setPhase] = useState<Phase>('idle');
  const [room, setRoom] = useState<Room>();
  const [participation, setParticipation] =
    useState<NativeMediaParticipation>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string>();
  const [joinedAt, setJoinedAt] = useState<number>();
  const [devices, setDevices] = useState<
    Record<'microphones' | 'cameras', MediaDevice[]>
  >({ microphones: [], cameras: [] });
  const [, render] = useState(0);

  function stopCapture() {
    previewing.current = undefined;
    for (const track of Object.values(captured.current)) track.stop();
    captured.current = {};
  }
  useEffect(
    () => () => {
      const attempt = active.current;
      active.current = undefined;
      stopCapture();
      if (attempt) void release(attempt).catch(() => undefined);
    },
    [],
  );

  async function listDevices() {
    const list = async (kind: MediaDeviceKind, name: string) => {
      const found = await navigator.mediaDevices.enumerateDevices();
      return found
        .filter((device) => device.kind === kind && device.deviceId)
        .map((device, index) => ({
          id: device.deviceId,
          label: device.label || `${name} ${index + 1}`,
        }));
    };
    setDevices({
      microphones: await list('audioinput', 'Microphone'),
      cameras: await list('videoinput', 'Camera'),
    });
  }

  async function capture(wanted: CaptureControl[]) {
    const opened = previewing.current;
    const { createLocalTracks } = await import('livekit-client');
    const options = (control: CaptureControl) => {
      if (!wanted.includes(control)) return false;
      const deviceId = deviceIds.current[control];
      return deviceId ? { deviceId } : true;
    };
    const tracks = await createLocalTracks({
      audio: options('microphone'),
      video: options('camera'),
    });
    if (!opened || previewing.current !== opened) {
      for (const track of tracks) track.stop();
      return;
    }
    for (const track of tracks) {
      if (isCamera(track)) captured.current.camera = track;
      else captured.current.microphone = track as LocalAudioTrack;
    }
    render((current) => current + 1);
  }

  /** Shows the person themselves and their devices, before anyone else. */
  async function open() {
    if (previewing.current || active.current) return;
    const opened = {};
    previewing.current = opened;
    setNotice(undefined);
    setPhase('preview');
    setBusy(true);
    try {
      await capture(['microphone', 'camera']);
    } catch {
      // One may be missing or refused while the other works.
      const results = [];
      for (const control of ['microphone', 'camera'] as const) {
        results.push(
          await capture([control]).then(
            () => true,
            () => false,
          ),
        );
      }
      if (previewing.current === opened && !results.includes(true)) {
        setNotice(blocked);
      }
    } finally {
      if (previewing.current === opened) setBusy(false);
    }
    if (previewing.current === opened) {
      await listDevices().catch(() => undefined);
    }
  }

  function close() {
    const attempt = active.current;
    active.current = undefined;
    stopCapture();
    setBusy(false);
    setPhase('idle');
    setNotice(undefined);
    if (attempt) void release(attempt).catch(() => undefined);
  }

  async function togglePreview(control: CaptureControl) {
    if (pendingControl.current) return;
    setNotice(undefined);
    const track = captured.current[control];
    if (track) {
      track.stop();
      delete captured.current[control];
      render((current) => current + 1);
      return;
    }
    pendingControl.current = true;
    setBusy(true);
    try {
      await capture([control]);
      await listDevices();
    } catch {
      setNotice(blocked);
    } finally {
      pendingControl.current = false;
      setBusy(false);
    }
  }

  async function chooseDevice(control: CaptureControl, deviceId: string) {
    deviceIds.current[control] = deviceId;
    render((current) => current + 1);
    try {
      await captured.current[control]?.setDeviceId(deviceId);
    } catch {
      setNotice('That device could not be used. Choose another.');
    }
  }

  async function join() {
    if (active.current) return;
    const attempt: Attempt = { abort: new AbortController() };
    active.current = attempt;
    setPhase('connecting');
    setNotice(undefined);
    const key = retryKey.current ?? crypto.randomUUID();
    retryKey.current = key;

    try {
      const credential = await requestCredential(key, attempt.abort.signal);
      if (active.current !== attempt) return;
      validateNativeMediaCredential(credential);
      const sdk = await import('livekit-client');
      if (active.current !== attempt) return;
      const { microphone, camera } = deviceIds.current;
      const nextRoom = new sdk.Room({
        adaptiveStream: true,
        dynacast: true,
        ...(microphone
          ? { audioCaptureDefaults: { deviceId: microphone } }
          : {}),
        ...(camera ? { videoCaptureDefaults: { deviceId: camera } } : {}),
      });
      attempt.room = nextRoom;
      attempt.participation = credential.participation;
      const refresh = () => {
        if (active.current === attempt) render((current) => current + 1);
      };
      for (const event of [
        sdk.RoomEvent.ParticipantConnected,
        sdk.RoomEvent.ParticipantDisconnected,
        sdk.RoomEvent.TrackSubscribed,
        sdk.RoomEvent.TrackUnsubscribed,
        sdk.RoomEvent.TrackMuted,
        sdk.RoomEvent.TrackUnmuted,
        sdk.RoomEvent.LocalTrackPublished,
        sdk.RoomEvent.LocalTrackUnpublished,
        sdk.RoomEvent.ParticipantNameChanged,
        sdk.RoomEvent.ActiveSpeakersChanged,
        sdk.RoomEvent.AudioPlaybackStatusChanged,
      ] as const) {
        nextRoom.on(event, refresh);
      }
      nextRoom.on(sdk.RoomEvent.Reconnecting, () => {
        if (active.current === attempt) setPhase('reconnecting');
      });
      nextRoom.on(sdk.RoomEvent.Reconnected, () => {
        if (active.current === attempt) {
          setPhase('connected');
          refresh();
        }
      });
      nextRoom.on(sdk.RoomEvent.Disconnected, () => {
        if (active.current !== attempt) return;
        active.current = undefined;
        retryKey.current = undefined;
        setRoom(undefined);
        setParticipation(undefined);
        setPhase('idle');
        setNotice('The meeting connection ended. You can join again.');
        void release(attempt).catch(() => undefined);
      });
      await nextRoom.connect(credential.serverUrl, credential.participantToken);
      if (active.current !== attempt) {
        await release(attempt);
        return;
      }
      // What was chosen before joining now belongs to the meeting.
      const tracks = captured.current;
      captured.current = {};
      previewing.current = undefined;
      const controls = mediaControlsFor(credential.participation);
      setRoom(nextRoom);
      setParticipation(credential.participation);
      setPhase('connected');
      setJoinedAt(Date.now());
      const started = await Promise.allSettled([
        nextRoom.startAudio(),
        ...(['microphone', 'camera'] as const).map(async (control) => {
          const track = tracks[control];
          if (!track) return;
          if (controls[control]) {
            await nextRoom.localParticipant.publishTrack(track);
          } else track.stop();
        }),
      ]);
      if (active.current !== attempt) {
        for (const track of Object.values(tracks)) track.stop();
        return;
      }
      // Blocked sound has its own button; the meeting shows it.
      if (started.slice(1).some((result) => result.status === 'rejected')) {
        setNotice(
          'You joined, but your camera or microphone did not start. Try turning it on again.',
        );
      }
      refresh();
    } catch {
      if (active.current !== attempt) return;
      active.current = undefined;
      await release(attempt).catch(() => undefined);
      setRoom(undefined);
      setParticipation(undefined);
      setPhase(previewing.current ? 'preview' : 'idle');
      setNotice('You could not join the meeting. Try again.');
    }
  }

  async function leave() {
    const attempt = active.current;
    active.current = undefined;
    retryKey.current = undefined;
    setRoom(undefined);
    setParticipation(undefined);
    setPhase('idle');
    setNotice(undefined);
    if (!attempt) return;
    try {
      await release(attempt);
    } catch {
      setNotice('Leaving the meeting could not be confirmed.');
    }
  }

  async function toggle(control: Control) {
    const attempt = active.current;
    if (
      !attempt?.room ||
      !attempt.participation ||
      phase !== 'connected' ||
      pendingControl.current ||
      !mediaControlsFor(attempt.participation)[control]
    ) {
      return;
    }
    pendingControl.current = true;
    setBusy(true);
    setNotice(undefined);
    try {
      const local = attempt.room.localParticipant;
      if (control === 'camera')
        await local.setCameraEnabled(!local.isCameraEnabled);
      if (control === 'microphone')
        await local.setMicrophoneEnabled(!local.isMicrophoneEnabled);
      if (control === 'screen')
        // Sound from a shared video or tab goes with the picture.
        await local.setScreenShareEnabled(!local.isScreenShareEnabled, {
          audio: true,
        });
    } catch (error) {
      // Closing the browser's own chooser is a choice, not a failure.
      const declined =
        control === 'screen' &&
        error instanceof Error &&
        error.name === 'NotAllowedError';
      if (active.current === attempt && !declined) {
        setNotice(
          control === 'screen'
            ? 'Your screen could not be shared.'
            : blocked.replace(', or join without them', ''),
        );
      }
    } finally {
      pendingControl.current = false;
      setBusy(false);
      if (active.current === attempt) render((current) => current + 1);
    }
  }

  async function enableAudio() {
    const attempt = active.current;
    if (!attempt?.room) return;
    try {
      await attempt.room.startAudio();
      if (active.current === attempt) render((current) => current + 1);
    } catch {
      if (active.current === attempt)
        setNotice('Your browser is blocking sound from this site.');
    }
  }

  return {
    room,
    phase,
    participation,
    busy,
    notice,
    joinedAt,
    preview: captured.current,
    devices,
    deviceIds: deviceIds.current,
    open,
    close,
    togglePreview,
    chooseDevice,
    join,
    leave,
    toggle,
    enableAudio,
  };
}
