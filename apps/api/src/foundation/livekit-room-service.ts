import { SignJWT } from 'jose';
import type { LiveKitConfiguration } from './livekit.js';

/** Server-side LiveKit room administration over its Twirp HTTP API. Only for
 * work the canonical database already decided; it authorizes nothing. */
export interface LiveKitRoomService {
  /** Ends the room for everyone. A room the provider no longer has is done. */
  deleteRoom(room: string): Promise<void>;
  /** Disconnects one participant. One the provider no longer has is done. */
  removeParticipant(room: string, identity: string): Promise<void>;
}

const roomName = /^bc-room-[a-f0-9]{64}$/;
const participantIdentity = /^bc-participant-[a-f0-9]{64}$/;
const timeoutMs = 10_000;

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

  async function call(method: string, room: string, body: object) {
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
    // Twirp reports a missing room or participant as 404 not_found.
    if (response.ok || response.status === 404) {
      await response.body?.cancel();
      return;
    }
    await response.body?.cancel();
    throw new LiveKitRoomServiceError(response.status);
  }

  return {
    deleteRoom: (room) => call('DeleteRoom', room, { room }),
    removeParticipant(room, identity) {
      if (!participantIdentity.test(identity)) {
        return Promise.reject(new Error('Invalid media participant'));
      }
      return call('RemoveParticipant', room, { room, identity });
    },
  };
}
