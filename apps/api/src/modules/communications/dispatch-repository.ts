import type { Database } from '../../foundation/database.js';
import {
  optionalWorkerRow,
  workerRecorded,
} from '../../foundation/errors.js';
import type { CampaignReceiptRepository } from './dispatch-receipts.js';
import type { CampaignDispatchRepository } from './dispatch-worker.js';

const claimSql = 'SELECT * FROM becomuna_auth.claim_campaign_delivery($1,$2)';
const beginSql =
  'SELECT * FROM becomuna_auth.begin_campaign_delivery($1,$2,$3)';

/** A dedicated worker connection, never an ordinary application principal. */
export function createCampaignDispatchRepository(
  database: Database,
): CampaignDispatchRepository & CampaignReceiptRepository {
  return {
    claimNext(claimId, provider) {
      return database.run({ readOnly: false }, async (sql) => {
        const result = await sql.query<{
          delivery_id: string;
          claim_id: string;
          expires_at: Date;
        }>(claimSql, [claimId, provider]);
        const row = optionalWorkerRow(result.rows);
        return row
          ? {
              deliveryId: row.delivery_id,
              claimId: row.claim_id,
              expiresAt: row.expires_at,
            }
          : undefined;
      });
    },
    beginAttempt(claim, provider) {
      return database.run({ readOnly: false }, async (sql) => {
        const result = await sql.query<{
          attempt_id: string;
          provider: string;
          sender: string;
          destination: string;
          subject: string;
          body_text: string;
          idempotency_key: string;
        }>(beginSql, [claim.deliveryId, claim.claimId, provider]);
        const row = optionalWorkerRow(result.rows);
        return row
          ? {
              attemptId: row.attempt_id,
              provider: row.provider,
              message: {
                from: row.sender,
                to: row.destination,
                subject: row.subject,
                text: row.body_text,
                deliveryId: claim.deliveryId,
                idempotencyKey: row.idempotency_key,
              },
            }
          : undefined;
      });
    },
    recordReceipt(event) {
      return database.run({ readOnly: false }, async (sql) => {
        const result = await sql.query<{ recorded: boolean }>(
          'SELECT becomuna_auth.record_campaign_delivery_receipt($1,$2,$3,$4,$5,$6) AS recorded',
          [
            event.deliveryId,
            event.provider,
            event.eventId,
            event.reference,
            event.occurredAt,
            event.state,
          ],
        );
        return workerRecorded(result.rows[0]?.recorded);
      });
    },
    recordOutcome(claim, attemptId, outcome) {
      return database.run({ readOnly: false }, async (sql) => {
        const result = await sql.query<{ recorded: boolean }>(
          'SELECT becomuna_auth.record_campaign_delivery_outcome($1,$2,$3,$4,$5,$6,$7) AS recorded',
          [
            claim.deliveryId,
            claim.claimId,
            attemptId,
            outcome.provider,
            outcome.state,
            outcome.state === 'accepted' ? outcome.reference : null,
            outcome.state === 'rejected' && outcome.retryable,
          ],
        );
        return workerRecorded(result.rows[0]?.recorded);
      });
    },
  };
}