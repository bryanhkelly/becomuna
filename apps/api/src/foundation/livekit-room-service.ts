import { SignJWT } from 'jose';
import type { LiveKitConfiguration } from './livekit.js';

/** Server-side LiveKit room administration over its Twirp HTTP API. Only for
 * work the canonical database already decided; it authorizes nothing. */
export interface LiveKitRoomService {
  /** Ends the room for everyone. A room the provider no longer has is done. */
  deleteRoom(room: string): Promise<void>;
  /** Disconnects one participant. One the provider no longer has is done. */
  removeParticipant(room: string, identity: string): Promise<void>;
  /** Mutes a connected participant's microphone; they may unmute. Returns
   * how many tracks were muted. */
  muteParticipant(room: string, identity: string): Promise<number>;
}

const roomName = /^bc-room-[a-f0-9]{64}$/;
const participantIdentity = /^bc-participant-[a-f0-9]{64}$/;
const timeoutMs = 10_000;

/** Unmuted audio track ids of a GetParticipant response (protobuf JSON:
 * enums as names or numbers, AUDIO = 0, MICROPHONE = 2). */
function microphoneTracks(participant: unknown): string[] {
  if (typeof participant !== 'object' || participant === null) return [];
  const tracks = (participant as { tracks?: unknown }).tracks;
  if (!Array.isArray(tracks)) return [];
  return tracks.flatMap((track: unknown) => {
    if (typeof track !== 'object' || track === null) return [];
    const { sid, type, source, muted } = track as Record<string, unknown>;
    const audio =
      type === 'AUDIO' ||
      type === 0 ||
      (type === undefined && (source === 'MICROPHONE' || source === 2));
    return audio && muted !== true && typeof sid === 'string' && sid
      ? [sid]
      : [];
  });
}

export class LiveKitRoomServiceError extends Error {
  constructor(readonly status: number) {
    super(`LiveKit room service failed (${status})`);
  }
}

async function adminToken(configuration: LiveKitConfiguration, room: string) {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({ video: { room, roomAdmin: true } })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setIssuer(configuration.apiKey)
    .setIssuedAt(now)
    .setNotBefore(now)
    .setExpirationTime(now + 60)
    .sign(Buffer.from(configuration.apiSecret, 'utf8'));
}

export function createLiveKitRoomService(
  configuration: LiveKitConfiguration,
  fetchImpl: typeof fetch = fetch,
): LiveKitRoomService {
  const origin = new URL(configuration.serverUrl);
  origin.protocol = 'https:';

  async function call(
    method: string,
    room: string,
    body: object,
  ): Promise<unknown> {
    if (!roomName.test(room)) throw new Error('Invalid media room');
    const response = await fetchImpl(
      new URL(`/twirp/livekit.RoomService/${method}`, origin),
      {
        method: 'POST',
        headers: {
          authorization: `Bearer ${await adminToken(configuration, room)}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify(body),
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
      },
    );
    if (response.ok) {
      return response.json().catch(() => ({}));
    }
    // Twirp reports a missing room or participant as 404 not_found.
    if (response.status === 404) {
      await response.body?.cancel();
      return undefined;
    }
    await response.body?.cancel();
    throw new LiveKitRoomServiceError(response.status);
  }

  function requireIdentity(identity: string) {
    if (!participantIdentity.test(identity)) {
      throw new Error('Invalid media participant');
    }
  }

  return {
    async deleteRoom(room) {
      await call('DeleteRoom', room, { room });
    },
    async removeParticipant(room, identity) {
      requireIdentity(identity);
      await call('RemoveParticipant', room, { room, identity });
    },
    async muteParticipant(room, identity) {
      requireIdentity(identity);
      const participant = await call('GetParticipant', room, {
        room,
        identity,
      });
      let muted = 0;
      for (const track of microphoneTracks(participant)) {
        await call('MutePublishedTrack', room, {
          room,
          identity,
          track_sid: track,
          muted: true,
        });
        muted += 1;
      }
      return muted;
    },
  };
}
