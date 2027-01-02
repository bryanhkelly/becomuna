import { createHash } from 'node:crypto';
import { SignJWT } from 'jose';
import { requiredSettings, ServiceSettingsError } from './service-settings.js';

export interface LiveKitConfiguration {
  serverUrl: string;
  apiKey: string;
  apiSecret: string;
}

export type MediaParticipation = 'viewer' | 'participant' | 'presenter';

/** All identifiers and the role must come from an authorized canonical command.
 * This adapter is not itself an authorization boundary or an HTTP endpoint.
 */
export interface AuthorizedMediaJoin {
  ownerOrganizationId: string;
  roomInstanceId: string;
  actorPersonId: string;
  connectionId: string;
  participation: MediaParticipation;
}

const ttlSeconds = 120;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function opaqueId(prefix: string, ids: string[]): string {
  if (ids.some((id) => !uuid.test(id))) {
    throw new Error('Invalid canonical media identity');
  }
  return (
    prefix +
    createHash('sha256')
      .update(JSON.stringify(ids.map((id) => id.toLowerCase())))
      .digest('hex')
  );
}

/** No credentials means disabled; partial or insecure configuration fails closed. */
export function loadLiveKitConfiguration(
  environment: NodeJS.ProcessEnv = process.env,
): LiveKitConfiguration | undefined {
  const names = [
    'LIVEKIT_URL',
    'LIVEKIT_API_KEY',
    'LIVEKIT_API_SECRET',
  ] as const;
  if (names.every((name) => !environment[name]?.trim())) return undefined;
  const values = requiredSettings('LiveKit', environment, names);
  const serverUrl = values.LIVEKIT_URL;
  const apiKey = values.LIVEKIT_API_KEY;
  const apiSecret = values.LIVEKIT_API_SECRET;
  try {
    const url = new URL(serverUrl);
    if (
      url.protocol !== 'wss:' ||
      url.username ||
      url.password ||
      url.pathname !== '/' ||
      url.search ||
      url.hash ||
      apiKey !== apiKey.trim() ||
      apiSecret !== apiSecret.trim() ||
      Buffer.byteLength(apiSecret) < 32
    ) {
      throw new Error('Invalid configuration');
    }
    return { serverUrl: url.origin, apiKey, apiSecret };
  } catch {
    throw new ServiceSettingsError(
      'LiveKit configuration is invalid: LIVEKIT_URL must be a wss:// address and LIVEKIT_API_SECRET at least 32 characters',
    );
  }
}

export function liveKitJoinClaims(join: AuthorizedMediaJoin) {
  const room = opaqueId('bc-room-', [
    join.ownerOrganizationId,
    join.roomInstanceId,
  ]);
  const identity = opaqueId('bc-participant-', [
    join.ownerOrganizationId,
    join.roomInstanceId,
    join.actorPersonId,
    join.connectionId,
  ]);
  if (
    join.participation !== 'viewer' &&
    join.participation !== 'participant' &&
    join.participation !== 'presenter'
  ) {
    throw new Error('Invalid media participation');
  }
  const sources =
    join.participation === 'presenter'
      ? ['camera', 'microphone', 'screen_share', 'screen_share_audio']
      : join.participation === 'participant'
        ? ['camera', 'microphone']
        : [];
  return {
    identity,
    video: {
      room,
      roomJoin: true,
      roomCreate: false,
      roomList: false,
      roomAdmin: false,
      roomRecord: false,
      ingressAdmin: false,
      canSubscribe: true,
      canPublish: sources.length > 0,
      canPublishData: false,
      canUpdateOwnMetadata: false,
      canPublishSources: sources,
    },
  };
}

/** Issue only after current membership, room and participation authorization.
 * Never persist, log or cache the returned token. Expiry limits initial joins,
 * not the duration of a connected room; revocation requires server enforcement.
 */
export async function issueLiveKitJoinCredential(
  configuration: LiveKitConfiguration,
  join: AuthorizedMediaJoin,
  /** What the others in the meeting see. */
  name: string,
) {
  const { identity, video } = liveKitJoinClaims(join);
  const now = Math.floor(Date.now() / 1000);
  const expiresAt = now + ttlSeconds;
  const participantToken = await new SignJWT({ name, video })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setIssuer(configuration.apiKey)
    .setSubject(identity)
    .setIssuedAt(now)
    .setNotBefore(now)
    .setExpirationTime(expiresAt)
    .sign(Buffer.from(configuration.apiSecret, 'utf8'));
  return {
    serverUrl: configuration.serverUrl,
    participantToken,
    expiresAt: new Date(expiresAt * 1000).toISOString(),
  };
}
