import { SignJWT } from 'jose';
import type { LiveKitConfiguration } from './livekit.js';
import type { EgressS3Upload } from './recording-storage.js';

/** Where a LiveKit egress stands (protobuf `EgressStatus`). */
export type EgressStatus =
  | 'starting'
  | 'active'
  | 'ending'
  | 'complete'
  | 'failed'
  | 'aborted'
  | 'limit_reached';

export interface EgressState {
  status: EgressStatus;
  startedAt: Date | null;
  endedAt: Date | null;
  sizeBytes: number | null;
  durationMs: number | null;
  error: string | null;
}

/** Server-side LiveKit Egress over its Twirp HTTP API, for recordings the
 * canonical database already decided. It authorizes nothing. */
export interface LiveKitEgressService {
  /** Records the whole room to one MP4 file; returns the egress id. */
  startRoomRecording(
    room: string,
    filepath: string,
    upload: EgressS3Upload,
  ): Promise<string>;
  /** Records one participant (camera, microphone and screen share) to one
   * MP4 file; returns the egress id. */
  startParticipantRecording(
    room: string,
    identity: string,
    filepath: string,
    upload: EgressS3Upload,
  ): Promise<string>;
  /** Stops an egress; one the provider already finished counts as stopped. */
  stopEgress(egressId: string): Promise<void>;
  /** The egress as the provider reports it; undefined when it has none. */
  getEgress(egressId: string): Promise<EgressState | undefined>;
}

export class LiveKitEgressError extends Error {
  constructor(readonly status: number) {
    super(`LiveKit egress failed (${status})`);
  }
}

const roomName = /^bc-room-[a-f0-9]{64}$/;
const egressPattern = /^EG_[A-Za-z0-9]{1,64}$/;
const timeoutMs = 15_000;
const statuses: readonly EgressStatus[] = [
  'starting',
  'active',
  'ending',
  'complete',
  'failed',
  'aborted',
  'limit_reached',
];

/** Protobuf JSON may use either the proto field name or its camelCase. */
function field(value: Record<string, unknown>, name: string): unknown {
  if (name in value) return value[name];
  const camel = name.replace(/_([a-z])/g, (_match, letter: string) =>
    letter.toUpperCase(),
  );
  return value[camel];
}

/** int64 values may arrive as numbers or decimal strings. */
function integer(value: unknown): number | null {
  const number =
    typeof value === 'string' && /^\d{1,20}$/.test(value)
      ? Number(value)
      : value;
  return typeof number === 'number' && Number.isFinite(number) && number > 0
    ? number
    : null;
}

/** LiveKit times are Unix nanoseconds; tolerate milliseconds or seconds. */
function time(value: unknown): Date | null {
  const number = integer(value);
  if (number === null) return null;
  const ms =
    number > 1e17 ? number / 1e6 : number > 1e12 ? number : number * 1000;
  const date = new Date(Math.round(ms));
  return Number.isNaN(date.getTime()) ? null : date;
}

function status(value: unknown): EgressStatus | null {
  if (typeof value === 'number') return statuses[value] ?? null;
  if (typeof value !== 'string') return null;
  const name = value.replace(/^EGRESS_/, '').toLowerCase();
  return statuses.find((item) => item === name) ?? null;
}

/** The parts of an `EgressInfo` Becomuna keeps. */
export function readEgressInfo(info: unknown): EgressState | undefined {
  if (typeof info !== 'object' || info === null) return undefined;
  const value = info as Record<string, unknown>;
  const current = status(field(value, 'status'));
  if (!current) return undefined;
  const results = field(value, 'file_results');
  const file =
    Array.isArray(results) && typeof results[0] === 'object' && results[0]
      ? (results[0] as Record<string, unknown>)
      : (field(value, 'file') as Record<string, unknown> | undefined);
  const durationNs = file ? integer(field(file, 'duration')) : null;
  const error = field(value, 'error');
  return {
    status: current,
    startedAt: time(field(value, 'started_at')),
    endedAt: time(field(value, 'ended_at')),
    sizeBytes: file ? integer(field(file, 'size')) : null,
    durationMs: durationNs === null ? null : Math.round(durationNs / 1e6),
    error: typeof error === 'string' && error ? error.slice(0, 200) : null,
  };
}

async function recordToken(configuration: LiveKitConfiguration) {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({ video: { roomRecord: true } })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setIssuer(configuration.apiKey)
    .setIssuedAt(now)
    .setNotBefore(now)
    .setExpirationTime(now + 60)
    .sign(Buffer.from(configuration.apiSecret, 'utf8'));
}

export function createLiveKitEgressService(
  configuration: LiveKitConfiguration,
  fetchImpl: typeof fetch = fetch,
): LiveKitEgressService {
  const origin = new URL(configuration.serverUrl);
  origin.protocol = 'https:';

  /** Calls one Egress method; undefined when the provider has no such egress. */
  async function call(method: string, body: object): Promise<unknown> {
    const response = await fetchImpl(
      new URL(`/twirp/livekit.Egress/${method}`, origin),
      {
        method: 'POST',
        headers: {
          authorization: `Bearer ${await recordToken(configuration)}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify(body),
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
      },
    );
    if (response.ok) return response.json().catch(() => ({}));
    await response.body?.cancel();
    // Twirp: not_found is 404; stopping a finished egress is a failed
    // precondition (412).
    if (response.status === 404 || response.status === 412) return undefined;
    throw new LiveKitEgressError(response.status);
  }

  function requireEgress(egressId: string) {
    if (!egressPattern.test(egressId)) throw new Error('Invalid egress');
  }

  function egressIdOf(info: unknown): string {
    const egressId =
      typeof info === 'object' && info !== null
        ? field(info as Record<string, unknown>, 'egress_id')
        : undefined;
    if (typeof egressId !== 'string' || !egressPattern.test(egressId)) {
      throw new LiveKitEgressError(502);
    }
    return egressId;
  }

  return {
    async startRoomRecording(room, filepath, upload) {
      if (!roomName.test(room)) throw new Error('Invalid media room');
      return egressIdOf(
        await call('StartRoomCompositeEgress', {
          room_name: room,
          layout: 'grid',
          file_outputs: [{ file_type: 'MP4', filepath, s3: upload }],
        }),
      );
    },
    async startParticipantRecording(room, identity, filepath, upload) {
      if (!roomName.test(room)) throw new Error('Invalid media room');
      if (!/^[A-Za-z0-9_.:-]{1,128}$/.test(identity)) {
        throw new Error('Invalid participant');
      }
      return egressIdOf(
        await call('StartParticipantEgress', {
          room_name: room,
          identity,
          screen_share: true,
          file_outputs: [{ file_type: 'MP4', filepath, s3: upload }],
        }),
      );
    },
    async stopEgress(egressId) {
      requireEgress(egressId);
      await call('StopEgress', { egress_id: egressId });
    },
    async getEgress(egressId) {
      requireEgress(egressId);
      const list = await call('ListEgress', { egress_id: egressId });
      if (typeof list !== 'object' || list === null) return undefined;
      const items = field(list as Record<string, unknown>, 'items');
      return Array.isArray(items) ? readEgressInfo(items[0]) : undefined;
    },
  };
}
