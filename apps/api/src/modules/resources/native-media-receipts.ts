import type { Database } from '../../foundation/database.js';
import { ApiError, requireSingleMutationRow } from '../../foundation/errors.js';
import {
  readNativeMediaObservation,
  type NativeMediaObservation,
  type NativeMediaWebhookAccount,
} from './native-media-observation.js';

export interface NativeMediaReceipt {
  receiptId: string;
  replayed: boolean;
}

/** Dedicated callback worker database, never an application principal. */
export function createNativeMediaReceiptRepository(database: Database) {
  return {
    record(observation: NativeMediaObservation): Promise<NativeMediaReceipt> {
      return database.run({ readOnly: false }, async (sql) => {
        const result = await sql.query<{
          receipt_id: string;
          replayed: boolean;
        }>(
          'SELECT * FROM becomuna_auth.record_native_media_observation($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
          [
            observation.ownerOrganizationId,
            observation.providerConnectionId,
            observation.eventId,
            observation.eventKind,
            observation.occurredAt,
            observation.roomName,
            observation.roomSid,
            observation.participantIdentity,
            observation.participantSid,
            observation.payloadDigest,
            observation.signalHash,
          ],
        );
        const row = requireSingleMutationRow(result.rows);
        return { receiptId: row.receipt_id, replayed: row.replayed };
      });
    },
  };
}

export interface NativeMediaReceiptRepository {
  record(observation: NativeMediaObservation): Promise<NativeMediaReceipt>;
}

/** Successful callback acknowledgement is returned only after the worker
 * transaction commits. An ignored signed event has no business effect. */
export async function reconcileNativeMediaReceipt(
  repository: NativeMediaReceiptRepository,
  rawBody: Buffer,
  authorization: string | undefined,
  account: NativeMediaWebhookAccount,
): Promise<NativeMediaReceipt | undefined> {
  let observation: NativeMediaObservation | undefined;
  try {
    observation = await readNativeMediaObservation(
      rawBody,
      authorization,
      account,
    );
  } catch {
    throw new ApiError(
      401,
      'unauthenticated',
      'Media callback authentication failed.',
    );
  }
  if (!observation) return undefined;
  return repository.record(observation);
}
