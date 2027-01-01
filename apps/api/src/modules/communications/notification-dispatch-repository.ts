import type { Database, Sql } from '../../foundation/database.js';
import { optionalWorkerRow, workerRecorded } from '../../foundation/errors.js';
import type { CampaignReceiptRepository } from './dispatch-receipts.js';
import type { CampaignDispatchRepository } from './dispatch-worker.js';
import { notificationPath } from './notification-push-dispatch.js';

/**
 * Sender and web origin for notification email; both come from deployment.
 * `transactionalSender` sends security, emergency and transactional email
 * from its own address (a separate sending subdomain), so optional email
 * cannot harm their reputation; it falls back to `sender`. With
 * `unsubscribeOrigin`, the public API origin, optional email carries a
 * one-click List-Unsubscribe header.
 */
export interface NotificationEmailSettings {
  sender: string;
  origin: string;
  transactionalSender?: string;
  unsubscribeOrigin?: string;
}

/** Message classes that are always emailed and cannot be unsubscribed. */
const mandatoryClasses = new Set(['security', 'emergency', 'transactional']);

/**
 * RFC 8058 one-click unsubscribe headers. The URL is the public API route;
 * mail providers POST to it, and the token is its only authority.
 */
export function oneClickUnsubscribeHeaders(
  apiOrigin: string,
  path: string,
  token: string,
): Record<string, string> {
  return {
    'List-Unsubscribe': `<${apiOrigin}${path}/${encodeURIComponent(token)}>`,
    'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
  };
}

/**
 * The web page that confirms a one-click unsubscribe from the email body.
 * Opening it changes nothing; its button posts the token.
 */
export function notificationUnsubscribeUrl(
  origin: string,
  token: string,
): string {
  return `${origin}/unsubscribe/notifications/${encodeURIComponent(token)}`;
}

/** Where a person turns notification email on or off. */
export function notificationPreferencesUrl(origin: string): string {
  return `${origin}/me/settings/notifications`;
}

/**
 * Without the API origin there is no one-click link, so optional email names
 * the preferences page, which needs a visit, and sends no one-click header.
 */
export function preferencesUnsubscribeHeader(
  origin: string,
): Record<string, string> {
  return { 'List-Unsubscribe': `<${notificationPreferencesUrl(origin)}>` };
}

/** The https public API origin for one-click links; undefined when unset. */
export function apiOriginSetting(
  environment: NodeJS.ProcessEnv,
): string | undefined {
  const origin = environment['BECOMUNA_API_ORIGIN']?.trim();
  if (!origin) return undefined;
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    throw new Error('API origin configuration is invalid');
  }
  if (
    url.protocol !== 'https:' ||
    url.origin !== origin.replace(/\/$/, '') ||
    url.username ||
    url.password
  ) {
    throw new Error('API origin configuration is invalid');
  }
  return url.origin;
}

async function notificationOfDelivery(
  sql: Sql,
  deliveryId: string,
): Promise<string> {
  const result = await sql.query<{ id: string }>(
    'SELECT becomuna_auth.notification_of_delivery($1) AS id',
    [deliveryId],
  );
  const id = result.rows[0]?.id;
  if (!id) throw new Error('A notification delivery has no notification');
  return id;
}

async function notificationUnsubscribeToken(
  sql: Sql,
  aggregateType: 'notification_delivery' | 'notification_digest',
  aggregateId: string,
  attemptId: string,
): Promise<string | undefined> {
  const result = await sql.query<{ token: string | null }>(
    'SELECT becomuna_auth.notification_unsubscribe_token($1,$2,$3) AS token',
    [aggregateType, aggregateId, attemptId],
  );
  return result.rows[0]?.token ?? undefined;
}

const senderPattern =
  /^(?:[^<>@\r\n]{1,100} <[^\s<>@]+@[^\s<>@]+\.[A-Za-z]{2,63}>|[^\s<>@]+@[^\s<>@]+\.[A-Za-z]{2,63})$/;

/**
 * The https web origin used for links in email, with no path or credentials,
 * so a link cannot point anywhere else. Undefined when not configured.
 */
export function webOriginSetting(
  environment: NodeJS.ProcessEnv,
): string | undefined {
  const origin = environment['BECOMUNA_WEB_ORIGIN']?.trim();
  if (!origin) return undefined;
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    throw new Error('Web origin configuration is invalid');
  }
  if (
    url.protocol !== 'https:' ||
    url.origin !== origin.replace(/\/$/, '') ||
    url.username ||
    url.password
  ) {
    throw new Error('Web origin configuration is invalid');
  }
  return url.origin;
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
  const transactionalSender =
    environment['COMMUNICATIONS_TRANSACTIONAL_SENDER']?.trim() || undefined;
  if (!sender && !origin) return undefined;
  if (
    !sender ||
    !origin ||
    !senderPattern.test(sender) ||
    (transactionalSender !== undefined &&
      !senderPattern.test(transactionalSender))
  ) {
    throw new Error(
      'Notification email configuration is invalid: check COMMUNICATIONS_NOTIFICATION_SENDER (or AUTH_EMAIL_FROM), COMMUNICATIONS_TRANSACTIONAL_SENDER, BECOMUNA_WEB_ORIGIN and BECOMUNA_API_ORIGIN',
    );
  }
  try {
    const unsubscribeOrigin = apiOriginSetting(environment);
    return {
      sender,
      origin: webOriginSetting(environment) ?? '',
      ...(transactionalSender ? { transactionalSender } : {}),
      ...(unsubscribeOrigin ? { unsubscribeOrigin } : {}),
    };
  } catch {
    throw new Error(
      'Notification email configuration is invalid: check COMMUNICATIONS_NOTIFICATION_SENDER (or AUTH_EMAIL_FROM), COMMUNICATIONS_TRANSACTIONAL_SENDER, BECOMUNA_WEB_ORIGIN and BECOMUNA_API_ORIGIN',
    );
  }
}

/**
 * The whole email: the title, a link that opens this notification once the
 * person signs in, and one to their preferences. The title may name who sent
 * a message or announcement. `preview` is the start of its text, given only
 * for a person who turned previews on. No grade, child or record leaves the
 * product.
 * `preference` names the preference row that turned the email on; it is
 * absent for a class that is always emailed (security, emergency and
 * transactional), and the footer then says so. `unsubscribeUrl`, given only
 * for optional email, adds a link that turns this kind of email off without
 * signing in.
 */
export function notificationEmailText(
  title: string,
  preference: string | null,
  origin: string,
  notificationId: string,
  unsubscribeUrl?: string,
  preview?: string | null,
): string {
  return [
    title,
    '',
    ...(preview ? [preview, ''] : []),
    `Open it in Becomuna: ${origin}${notificationPath(notificationId)}`,
    '',
    preference
      ? `You receive this email because ${preference} email is on in your notification preferences. Change it at ${origin}/me/settings/notifications`
      : `You receive this email because it is about your account, a transaction or an official record. It cannot be turned off. Your notification preferences: ${origin}/me/settings/notifications`,
    ...(preference && unsubscribeUrl
      ? ['', `Stop this kind of email: ${unsubscribeUrl}`]
      : []),
  ].join('\n');
}

/**
 * A summary of activity notifications: their titles and fixed links, never a
 * preview. `remaining` counts titles left out of the list.
 * `unsubscribeUrl` adds a link that stops the summary without signing in.
 */
export function notificationDigestText(
  cadence: 'daily' | 'weekly',
  titles: readonly string[],
  remaining: number,
  origin: string,
  unsubscribeUrl?: string,
): string {
  return [
    `Your ${cadence} Becomuna summary`,
    '',
    ...titles.map((title) => `- ${title}`),
    ...(remaining > 0 ? [`- and ${remaining} more`] : []),
    '',
    `Sign in to Becomuna to see the details: ${origin}/notifications`,
    '',
    `You receive this summary because you chose a ${cadence} summary of update email in your notification preferences. Change it at ${origin}/me/settings/notifications`,
    ...(unsubscribeUrl ? ['', `Stop these summaries: ${unsubscribeUrl}`] : []),
  ].join('\n');
}

export function notificationDigestSubject(
  cadence: 'daily' | 'weekly',
  count: number,
): string {
  return `Your ${cadence} summary: ${count} ${count === 1 ? 'update' : 'updates'}`;
}

/**
 * Assembles the summaries whose scheduled time has passed. Runs before the
 * digest dispatch pass so a summary is sent in the pass that assembles it.
 */
export function assembleNotificationDigests(database: Database, limit: number) {
  return database.run({ readOnly: false }, async (sql) => {
    const result = await sql.query<{ assembled: number }>(
      'SELECT becomuna_auth.assemble_notification_digests($1) AS assembled',
      [limit],
    );
    return result.rows[0]?.assembled ?? 0;
  });
}

/**
 * Summary email through the same lease, attempt, outcome and receipt contract
 * as single notification email, on the same worker connection.
 */
export function createNotificationDigestRepository(
  database: Database,
  settings: NotificationEmailSettings,
): CampaignDispatchRepository & CampaignReceiptRepository {
  return {
    claimNext(claimId, provider) {
      return database.run({ readOnly: false }, async (sql) => {
        const result = await sql.query<{
          digest_id: string;
          claim_id: string;
          expires_at: Date;
        }>('SELECT * FROM becomuna_auth.claim_notification_digest($1,$2)', [
          claimId,
          provider,
        ]);
        const row = optionalWorkerRow(result.rows);
        return row
          ? {
              deliveryId: row.digest_id,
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
          cadence: 'daily' | 'weekly';
          titles: string[];
          remaining: number;
          idempotency_key: string;
        }>('SELECT * FROM becomuna_auth.begin_notification_digest($1,$2,$3)', [
          claim.deliveryId,
          claim.claimId,
          provider,
        ]);
        const row = optionalWorkerRow(result.rows);
        const token = row
          ? await notificationUnsubscribeToken(
              sql,
              'notification_digest',
              claim.deliveryId,
              row.attempt_id,
            )
          : undefined;
        return row
          ? {
              attemptId: row.attempt_id,
              provider: row.provider,
              message: {
                from: settings.sender,
                headers:
                  token && settings.unsubscribeOrigin
                    ? oneClickUnsubscribeHeaders(
                        settings.unsubscribeOrigin,
                        '/api/v1/public/notification-unsubscribes',
                        token,
                      )
                    : preferencesUnsubscribeHeader(settings.origin),
                to: row.destination,
                subject: notificationDigestSubject(
                  row.cadence,
                  row.titles.length + row.remaining,
                ),
                text: notificationDigestText(
                  row.cadence,
                  row.titles,
                  row.remaining,
                  settings.origin,
                  token
                    ? notificationUnsubscribeUrl(settings.origin, token)
                    : undefined,
                ),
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
          'SELECT becomuna_auth.record_notification_digest_outcome($1,$2,$3,$4,$5,$6,$7) AS recorded',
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
          'SELECT becomuna_auth.record_notification_digest_receipt($1,$2,$3,$4,$5,$6) AS recorded',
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
          preview?: string | null;
        }>(
          'SELECT * FROM becomuna_auth.begin_notification_delivery($1,$2,$3)',
          [claim.deliveryId, claim.claimId, provider],
        );
        const row = optionalWorkerRow(result.rows);
        const notificationId = row
          ? await notificationOfDelivery(sql, claim.deliveryId)
          : '';
        const mandatory = row ? mandatoryClasses.has(row.message_class) : true;
        const token =
          row && !mandatory
            ? await notificationUnsubscribeToken(
                sql,
                'notification_delivery',
                claim.deliveryId,
                row.attempt_id,
              )
            : undefined;
        return row
          ? {
              attemptId: row.attempt_id,
              provider: row.provider,
              message: {
                from: mandatory
                  ? (settings.transactionalSender ?? settings.sender)
                  : settings.sender,
                ...(token && settings.unsubscribeOrigin
                  ? {
                      headers: oneClickUnsubscribeHeaders(
                        settings.unsubscribeOrigin,
                        '/api/v1/public/notification-unsubscribes',
                        token,
                      ),
                    }
                  : mandatory
                    ? {}
                    : {
                        headers: preferencesUnsubscribeHeader(settings.origin),
                      }),
                to: row.destination,
                subject: row.subject,
                text: notificationEmailText(
                  row.subject,
                  row.category,
                  settings.origin,
                  notificationId,
                  token
                    ? notificationUnsubscribeUrl(settings.origin, token)
                    : undefined,
                  row.preview,
                ),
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
 * Receipts carry only the delivery id. Campaign deliveries, notification
 * deliveries and notification digests are separate tables with random ids,
 * so each receipt matches at most one.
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
