import { useEffect, useRef, useState } from 'react';
import type { Room } from 'livekit-client';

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

type Phase = 'idle' | 'connecting' | 'connected' | 'reconnecting';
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

async function release(attempt: Attempt) {
  attempt.abort.abort();
  if (!attempt.room) return;
  attempt.room.removeAllListeners();
  // Dispose stops the local publications, disconnects and removes SDK listeners.
  await attempt.room.dispose();
}

/** Session scope belongs to the parent: remount on occurrence/workspace change.
 * Media capture happens only on a distinct user action after authorization. */
export function useNativeMediaRoom(
  requestCredential: RequestNativeMediaCredential,
) {
  const active = useRef<Attempt | undefined>(undefined);
  const retryKey = useRef<string | undefined>(undefined);
  const pendingControl = useRef(false);
  const [phase, setPhase] = useState<Phase>('idle');
  const [room, setRoom] = useState<Room>();
  const [participation, setParticipation] =
    useState<NativeMediaParticipation>();
  const [busy, setBusy] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [notice, setNotice] = useState<string>();
  const [, render] = useState(0);
  useEffect(
    () => () => {
      const attempt = active.current;
      active.current = undefined;
      if (attempt) void release(attempt).catch(() => undefined);
    },
    [],
  );

  async function join() {
    if (active.current || leaving) return;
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
      const nextRoom = new sdk.Room({ adaptiveStream: true, dynacast: true });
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
        setNotice('The media connection ended. Join again to request access.');
        void release(attempt).catch(() => undefined);
      });
      await nextRoom.connect(credential.serverUrl, credential.participantToken);
      if (active.current !== attempt) {
        await release(attempt);
        return;
      }
      setRoom(nextRoom);
      setParticipation(credential.participation);
      setPhase('connected');
      refresh();
    } catch {
      if (active.current !== attempt) return;
      active.current = undefined;
      await release(attempt).catch(() => undefined);
      setRoom(undefined);
      setParticipation(undefined);
      setPhase('idle');
      setNotice(
        'Meeting access or media connection could not be confirmed. Retry to request access.',
      );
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
    setLeaving(true);
    try {
      await release(attempt);
    } catch {
      setNotice('Media disconnection could not be confirmed.');
    } finally {
      setLeaving(false);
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
        await local.setScreenShareEnabled(!local.isScreenShareEnabled);
    } catch {
      if (active.current === attempt) {
        setNotice(
          'The requested media device could not be enabled or changed. Check browser permissions.',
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
        setNotice('Audio playback is blocked by the browser.');
    }
  }

  return {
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
  };
}
