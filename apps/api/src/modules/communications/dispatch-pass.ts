import type { Database } from '../../foundation/database.js';
import { createCampaignDispatchRepository } from './dispatch-repository.js';
import {
  dispatchCampaignEmails,
  type CampaignDispatchRepository,
} from './dispatch-worker.js';
import type { EmailProvider } from './email-provider.js';
import { createGuestInvitationDispatchRepository } from './guest-invitation-dispatch.js';
import {
  assembleNotificationDigests,
  createNotificationDigestRepository,
  createNotificationDispatchRepository,
  type NotificationEmailSettings,
} from './notification-dispatch-repository.js';
import { dispatchNotificationPushes } from './notification-push-dispatch.js';
import {
  issueCareOverdueNotices,
  issueSafeguardingOverdueNotices,
} from './safeguarding-overdue.js';
import type { webPushSettings } from './web-push.js';

/** Upper bound on calendar reminders issued in one pass. */
const calendarReminderBatch = 500;

/** Upper bound on notification summaries assembled in one pass. */
const digestAssemblyBatch = 200;

export interface DispatchPassOptions {
  provider: EmailProvider;
  /** The web origin campaign unsubscribe links use. */
  origin: string;
  /** The public API origin, which turns on one-click unsubscribe. */
  unsubscribeOrigin?: string | undefined;
  /** Sender and origins for notification and guest email; unset skips both. */
  notifications?: NotificationEmailSettings | undefined;
  /** VAPID keys, which turn on web push. */
  push?: ReturnType<typeof webPushSettings>;
  limit: number;
  /** Once true, no further message is claimed. */
  stopping?: () => boolean;
}

/**
 * One pass, one role and one provider: overdue safety, health and support
 * notices first, then calendar reminders, campaign email,
 * each with an unsubscribe link, then notification email when it is
 * configured: single notification email, then the summaries whose time has
 * come, then invitations to outside calendar guests. These run the same
 * bounded dispatch loop. Web push follows when VAPID keys are configured.
 *
 * The API runs it (email-loop.ts), and so does the standalone command
 * (communications-dispatch.ts). Leases make overlapping passes safe.
 */
export async function runDispatchPass(
  database: Database,
  options: DispatchPassOptions,
) {
  const { provider, origin, unsubscribeOrigin, notifications, push } = options;
  const send = (repository: CampaignDispatchRepository) =>
    dispatchCampaignEmails(
      {
        claimNext: (claimId, name) =>
          options.stopping?.()
            ? Promise.resolve(undefined)
            : repository.claimNext(claimId, name),
        beginAttempt: (claim, name) => repository.beginAttempt(claim, name),
        recordOutcome: (claim, attemptId, outcome) =>
          repository.recordOutcome(claim, attemptId, outcome),
      },
      provider,
      options.limit,
    );
  // A failure here is reported when the pass ends; it stops no email.
  let overdueFailure: { error: unknown } | undefined;
  const keepFailure = (error: unknown) => {
    overdueFailure ??= { error };
    return 0;
  };
  const safeguardingOverdue =
    await issueSafeguardingOverdueNotices(database).catch(keepFailure);
  const careOverdue =
    await issueCareOverdueNotices(database).catch(keepFailure);
  // In-app calendar reminders are issued before email, so an opted-in reminder's
  // email is queued in time for this pass.
  const reminders = await database.run({ readOnly: false }, async (sql) => {
    const result = await sql.query<{ issued: number }>(
      'SELECT becomuna_auth.issue_calendar_reminders($1) AS issued',
      [calendarReminderBatch],
    );
    // Assignment due-date reminders run in the same pass (0134).
    const due = await sql.query<{ issued: number }>(
      'SELECT becomuna_auth.issue_assignment_due_reminders($1) AS issued',
      [calendarReminderBatch],
    );
    // Unsubmitted work a teacher chose to have recorded as missing (0227).
    const missing = await sql.query<{ issued: number }>(
      'SELECT becomuna_auth.record_due_missing_work($1) AS issued',
      [calendarReminderBatch],
    );
    // Site compliance document reminders run in the same pass (0157).
    const compliance = await sql.query<{ issued: number }>(
      'SELECT becomuna_auth.issue_site_compliance_reminders($1) AS issued',
      [calendarReminderBatch],
    );
    return (
      (result.rows[0]?.issued ?? 0) +
      (due.rows[0]?.issued ?? 0) +
      (missing.rows[0]?.issued ?? 0) +
      (compliance.rows[0]?.issued ?? 0)
    );
  });
  const campaigns = await send(
    createCampaignDispatchRepository(database, {
      origin,
      ...(unsubscribeOrigin ? { unsubscribeOrigin } : {}),
    }),
  );
  const notificationResult =
    notifications && !campaigns.stopped
      ? await send(
          createNotificationDispatchRepository(database, notifications),
        )
      : undefined;
  const digestsAssembled =
    notifications && !campaigns.stopped && !notificationResult?.stopped
      ? await assembleNotificationDigests(database, digestAssemblyBatch)
      : 0;
  const digestResult =
    notifications && !campaigns.stopped && !notificationResult?.stopped
      ? await send(createNotificationDigestRepository(database, notifications))
      : undefined;
  // Calendar email to outside guests, from the notification sender.
  const guestResult =
    notifications &&
    !campaigns.stopped &&
    !notificationResult?.stopped &&
    !digestResult?.stopped
      ? await send(
          createGuestInvitationDispatchRepository(database, notifications),
        )
      : undefined;
  // Push runs on its own: a stopped email pass does not hold back
  // emergency and security pushes.
  const pushResult =
    push && !options.stopping?.()
      ? await dispatchNotificationPushes(database, push, options.limit)
      : undefined;
  if (overdueFailure) throw overdueFailure.error;
  return {
    safeguardingOverdue,
    careOverdue,
    reminders,
    campaigns,
    notifications: notificationResult ?? null,
    digestsAssembled,
    digests: digestResult ?? null,
    guestInvitations: guestResult ?? null,
    pushes: pushResult ?? null,
  };
}

export type DispatchPassResult = Awaited<ReturnType<typeof runDispatchPass>>;

/** True when a pass stopped early or could not record what it sent. */
export function dispatchPassInterrupted(result: DispatchPassResult): boolean {
  return (
    [
      result.campaigns,
      result.notifications,
      result.digests,
      result.guestInvitations,
    ].some((pass) => pass !== null && (pass.stopped || pass.unrecorded > 0)) ||
    result.pushes?.stopped === true
  );
}
