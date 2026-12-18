import type { Database } from '../../foundation/database.js';
import { optionalWorkerRow, workerRecorded } from '../../foundation/errors.js';
import type { CampaignReceiptRepository } from './dispatch-receipts.js';
import type { CampaignDispatchRepository } from './dispatch-worker.js';

/** Sender and web origin for notification email; both come from deployment. */
export interface NotificationEmailSettings {
  sender: string;
  origin: string;
}

const senderPattern =
  /^(?:[^<>@\r\n]{1,100} <[^\s<>@]+@[^\s<>@]+\.[A-Za-z]{2,63}>|[^\s<>@]+@[^\s<>@]+\.[A-Za-z]{2,63})$/;

function httpsOrigin(
  value: string | undefined,
  label: string,
): string | undefined {
  const origin = value?.trim();
  if (!origin) return undefined;
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    throw new Error(`${label} configuration is invalid`);
  }
  if (
    url.protocol !== 'https:' ||
    url.origin !== origin.replace(/\/$/, '') ||
    url.username ||
    url.password
  ) {
    throw new Error(`${label} configuration is invalid`);
  }
  return url.origin;
}

/**
 * The https web origin used for links in email, with no path or credentials,
 * so a link cannot point anywhere else. Undefined when not configured.
 */
export function webOriginSetting(
  environment: NodeJS.ProcessEnv,
): string | undefined {
  return httpsOrigin(environment['BECOMUNA_WEB_ORIGIN'], 'Web origin');
}

/**
 * The public https origin of this API, for one-click unsubscribe links in
 * campaign email. Optional: without it campaign email links the web page.
 */
export function apiOriginSetting(
  environment: NodeJS.ProcessEnv,
): string | undefined {
  return httpsOrigin(environment['BECOMUNA_API_ORIGIN'], 'API origin');
}

/**
 * Notification email is off unless both settings are present. The origin must
 * be an https origin with no path, so links cannot point anywhere else.
 */
export function notificationEmailSettings(
  environment: NodeJS.ProcessEnv,
): NotificationEmailSettings | undefined {
  const sender = environment['COMMUNICATIONS_NOTIFICATION_SENDER']?.trim();
  const origin = environment['BECOMUNA_WEB_ORIGIN']?.trim();
  if (!sender && !origin) return undefined;
  if (!sender || !origin || !senderPattern.test(sender)) {
    throw new Error('Notification email configuration is invalid');
  }
  try {
    return { sender, origin: webOriginSetting(environment) ?? '' };
  } catch {
    throw new Error('Notification email configuration is invalid');
  }
}

/**
 * The whole email: the stored title and two fixed links. Nothing from the
 * notification payload, so no grade, name or message text leaves the product.
 * `preference` names the preference row that turned the email on; it is
 * absent for a class that is always emailed (security, emergency and
 * transactional), and the footer then says so.
 */
export function notificationEmailText(
  title: string,
  preference: string | null,
  origin: string,
): string {
  return [
    title,
    '',
    `Sign in to Becomuna to see the details: ${origin}/notifications`,
    '',
    preference
      ? `You receive this email because ${preference} email is on in your notification preferences. Change it at ${notificationPreferencesUrl(origin)}`
      : `You receive this email because it is about your account, a transaction or an official record. It cannot be turned off. Your notification preferences: ${notificationPreferencesUrl(origin)}`,
  ].join('\n');
}

/** Where a person turns notification email on or off. */
export function notificationPreferencesUrl(origin: string): string {
  return `${origin}/me/settings/notifications`;
}

/** A dedicated worker connection, never an ordinary application principal. */
export function createNotificationDispatchRepository(
  database: Database,
  settings: NotificationEmailSettings,
): CampaignDispatchRepository & CampaignReceiptRepository {
  return {
    claimNext(claimId, provider) {
      return database.run({ readOnly: false }, async (sql) => {
        const result = await sql.query<{
          delivery_id: string;
          claim_id: string;
          expires_at: Date;
        }>('SELECT * FROM becomuna_auth.claim_notification_delivery($1,$2)', [
          claimId,
          provider,
        ]);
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
          destination: string;
          subject: string;
          category: string | null;
          idempotency_key: string;
          message_class: string;
        }>(
          'SELECT * FROM becomuna_auth.begin_notification_delivery($1,$2,$3)',
          [claim.deliveryId, claim.claimId, provider],
        );
        const row = optionalWorkerRow(result.rows);
        return row
          ? {
              attemptId: row.attempt_id,
              provider: row.provider,
              message: {
                from: settings.sender,
                to: row.destination,
                subject: row.subject,
                text: notificationEmailText(
                  row.subject,
                  row.category,
                  settings.origin,
                ),
                // Optional email names the preferences page. Email that
                // cannot be turned off carries no unsubscribe header.
                ...(row.category
                  ? {
                      headers: {
                        'List-Unsubscribe': `<${notificationPreferencesUrl(settings.origin)}>`,
                      },
                    }
                  : {}),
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
          'SELECT becomuna_auth.record_notification_delivery_outcome($1,$2,$3,$4,$5,$6,$7) AS recorded',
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
    recordReceipt(event) {
      return database.run({ readOnly: false }, async (sql) => {
        const result = await sql.query<{ recorded: boolean }>(
          'SELECT becomuna_auth.record_notification_delivery_receipt($1,$2,$3,$4,$5,$6) AS recorded',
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
  };
}

/**
 * Receipts carry only the delivery id. Campaign and notification deliveries
 * are separate tables with random ids, so each receipt matches at most one.
 */
export function combinedReceiptRepository(
  ...repositories: CampaignReceiptRepository[]
): CampaignReceiptRepository {
  return {
    async recordReceipt(event) {
      for (const repository of repositories) {
        if (await repository.recordReceipt(event)) return true;
      }
      return false;
    },
  };
}
