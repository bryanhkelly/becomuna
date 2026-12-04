import type { Database } from '../../foundation/database.js';
import type { CampaignDispatchRepository } from './dispatch-worker.js';

/** A dedicated worker connection, never an ordinary application principal. */
export function createCampaignDispatchRepository(
  database: Database,
): CampaignDispatchRepository {
  return {
    claimNext(claimId, provider) {
      return database.run({ readOnly: false }, async (sql) => {
        const result = await sql.query<{
          delivery_id: string;
          claim_id: string;
          expires_at: Date;
        }>(
          'SELECT * FROM becomuna_auth.claim_campaign_delivery($1,$2)',
          [claimId, provider],
        );
        const row = result.rows[0];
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
        }>(
          'SELECT * FROM becomuna_auth.begin_campaign_delivery($1,$2,$3)',
          [claim.deliveryId, claim.claimId, provider],
        );
        const row = result.rows[0];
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
        return result.rows[0]?.recorded === true;
      });
    },
  };
}
