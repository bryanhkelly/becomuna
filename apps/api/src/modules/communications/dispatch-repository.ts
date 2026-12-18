import type { Database } from '../../foundation/database.js';
import { optionalWorkerRow, workerRecorded } from '../../foundation/errors.js';
import type { CampaignReceiptRepository } from './dispatch-receipts.js';
import type { CampaignDispatchRepository } from './dispatch-worker.js';

const claimSql = 'SELECT * FROM becomuna_auth.claim_campaign_delivery($1,$2)';
const beginSql =
  'SELECT * FROM becomuna_auth.begin_campaign_delivery($1,$2,$3)';

const tokenSql =
  'SELECT becomuna_auth.campaign_unsubscribe_token($1,$2) AS token';

/**
 * The campaign body followed by its unsubscribe link. The token is the
 * delivery's first attempt id, so retries send identical content.
 */
export function campaignEmailText(
  body: string,
  origin: string,
  token: string,
): string {
  return [
    body.trimEnd(),
    '',
    '--',
    `Unsubscribe from these emails: ${campaignUnsubscribeUrl(origin, token)}`,
  ].join('\n');
}

export function campaignUnsubscribeUrl(origin: string, token: string): string {
  return `${origin}/unsubscribe/${encodeURIComponent(token)}`;
}

/** The public API route that unsubscribes on a bare POST. */
export function campaignOneClickUrl(apiOrigin: string, token: string): string {
  return `${apiOrigin}/api/v1/public/campaign-unsubscribes/${encodeURIComponent(token)}`;
}

/**
 * List-Unsubscribe headers for a campaign email. With the API origin they
 * offer RFC 8058 one-click unsubscribe: one HTTPS URI that unsubscribes on a
 * POST of "List-Unsubscribe=One-Click". Without it, the header names the web
 * page, which needs a visit, so no one-click header is sent.
 */
export function campaignUnsubscribeHeaders(
  origin: string,
  token: string,
  apiOrigin?: string,
): Record<string, string> {
  return apiOrigin
    ? {
        'List-Unsubscribe': `<${campaignOneClickUrl(apiOrigin, token)}>`,
        'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
      }
    : { 'List-Unsubscribe': `<${campaignUnsubscribeUrl(origin, token)}>` };
}

/**
 * A dedicated worker connection, never an ordinary application principal.
 * With an origin, every campaign email carries an unsubscribe link and a
 * List-Unsubscribe header; the dispatch entry point always passes one. With
 * the API origin as well, the header is one-click.
 */
export function createCampaignDispatchRepository(
  database: Database,
  options: { origin?: string; apiOrigin?: string } = {},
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
        if (!row) return undefined;
        const origin = options.origin;
        let token: string | undefined;
        if (origin) {
          const tokens = await sql.query<{ token: string | null }>(tokenSql, [
            claim.deliveryId,
            row.attempt_id,
          ]);
          token = tokens.rows[0]?.token ?? undefined;
          if (!token) throw new Error('Unsubscribe token is unavailable');
        }
        return {
          attemptId: row.attempt_id,
          provider: row.provider,
          message: {
            from: row.sender,
            to: row.destination,
            subject: row.subject,
            text:
              origin && token
                ? campaignEmailText(row.body_text, origin, token)
                : row.body_text,
            ...(origin && token
              ? {
                  headers: campaignUnsubscribeHeaders(
                    origin,
                    token,
                    options.apiOrigin,
                  ),
                }
              : {}),
            deliveryId: claim.deliveryId,
            idempotencyKey: row.idempotency_key,
          },
        };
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
