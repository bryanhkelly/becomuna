import { createHash } from 'node:crypto';
import {
  verifyLiveKitWebhook,
  type LiveKitWebhookSigningKey,
} from '../../foundation/livekit-webhook.js';
import { uuidPattern } from '../../foundation/http.js';
import { webhookObject } from '../../foundation/webhooks.js';

type RoomEvent = 'room_started' | 'room_finished';
type ParticipantEvent =
  'participant_joined' | 'participant_left' | 'participant_connection_aborted';

export interface NativeMediaObservation {
  ownerOrganizationId: string;
  providerConnectionId: string;
  eventId: string;
  eventKind: RoomEvent | ParticipantEvent;
  occurredAt: string;
  roomName: string;
  roomSid: string;
  participantIdentity: string | null;
  participantSid: string | null;
  payloadDigest: string;
  signalHash: string;
}

export interface NativeMediaWebhookAccount {
  ownerOrganizationId: string;
  providerConnectionId: string;
  signingKey: LiveKitWebhookSigningKey;
}

function eventKind(value: string): value is RoomEvent | ParticipantEvent {
  return (
    value === 'room_started' ||
    value === 'room_finished' ||
    value === 'participant_joined' ||
    value === 'participant_left' ||
    value === 'participant_connection_aborted'
  );
}

function boundedSid(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
}

function occurredAt(value: unknown): string {
  // Protobuf JSON may carry an int64 timestamp as a decimal string.
  const seconds =
    typeof value === 'string' && /^\d{1,12}$/.test(value)
      ? Number(value)
      : value;
  if (
    typeof seconds !== 'number' ||
    !Number.isSafeInteger(seconds) ||
    seconds <= 0 ||
    seconds > 253402300799
  ) {
    throw new Error('Invalid media observation');
  }
  return new Date(seconds * 1000).toISOString();
}

/**
 * Authentic, account-scoped media evidence, not attendance or a lifecycle
 * command. Ignore unsupported events and non-Becomuna rooms after verification.
 * Never retain raw payloads, participant display names, metadata or credentials.
 */
export async function readNativeMediaObservation(
  rawBody: Buffer,
  authorization: string | undefined,
  account: NativeMediaWebhookAccount,
): Promise<NativeMediaObservation | undefined> {
  if (
    !uuidPattern.test(account.ownerOrganizationId) ||
    !uuidPattern.test(account.providerConnectionId)
  ) {
    throw new Error('Invalid media account binding');
  }
  const verified = await verifyLiveKitWebhook(
    rawBody,
    authorization,
    account.signingKey,
  );
  if (!eventKind(verified.eventType)) return undefined;
  const room = webhookObject(verified.payload['room']);
  const roomName = room?.['name'];
  if (typeof roomName !== 'string') {
    throw new Error('Invalid media observation');
  }
  if (!/^bc-room-[a-f0-9]{64}$/.test(roomName)) return undefined;
  const roomSid = room?.['sid'];
  if (!boundedSid(roomSid)) throw new Error('Invalid media observation');

  let participantIdentity: string | null = null;
  let participantSid: string | null = null;
  if (verified.eventType.startsWith('participant_')) {
    const participant = webhookObject(verified.payload['participant']);
    const identity = participant?.['identity'];
    const sid = participant?.['sid'];
    // LiveKit's recorder joins a recorded room as a hidden participant of
    // its own; it is neither a Becomuna participant nor usage.
    if (
      typeof identity === 'string' &&
      /^EG_[A-Za-z0-9]{1,64}$/.test(identity)
    ) {
      return undefined;
    }
    if (
      typeof identity !== 'string' ||
      !/^bc-participant-[a-f0-9]{64}$/.test(identity) ||
      !boundedSid(sid)
    ) {
      throw new Error('Invalid media observation');
    }
    participantIdentity = identity;
    participantSid = sid;
  }

  const scope = {
    ownerOrganizationId: account.ownerOrganizationId.toLowerCase(),
    providerConnectionId: account.providerConnectionId.toLowerCase(),
  };
  const observation = {
    ...scope,
    eventId: verified.eventId,
    eventKind: verified.eventType,
    occurredAt: occurredAt(verified.payload['createdAt']),
    roomName,
    roomSid,
    participantIdentity,
    participantSid,
  };
  // The signature/body digest authenticates this delivery. Stable normalized
  // fields detect conflicting event-ID replays even if transport metadata changes.
  const signalHash = createHash('sha256')
    .update(JSON.stringify(observation))
    .digest('hex');
  return {
    ...observation,
    payloadDigest: verified.payloadDigest,
    signalHash,
  };
}
