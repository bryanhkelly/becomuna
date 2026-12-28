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
  provider?: EmailProvider;
  /** The web origin campaign unsubscribe links use. */
  origin?: string;
  /** The public API origin, which turns on one-click unsubscribe. */
  unsubscribeOrigin?: string | undefined;
  /** Sender and origins for notification and guest email; unset skips both. */
  notifications?: NotificationEmailSettings | undefined;
  /** VAPID keys, which turn on web push. */
  push?: ReturnType<typeof webPushSettings>;
  limit: number;
  /** Independently disable scheduled in-app work when another worker owns it. */
  reminders?: boolean;
  /** Once true, no further message is claimed. */
  stopping?: () => boolean;
}

/** All reminder jobs commit independently; a failure cannot roll back
 * another job or stop the rest of this pass. */
export async function runReminderPass(
  database: Database,
  stopping?: () => boolean,
) {
  const failures: unknown[] = [];
  const attempt = async (job: () => Promise<number>) => {
    if (stopping?.()) return 0;
    try {
      return await job();
    } catch (error) {
      failures.push(error);
      return 0;
    }
  };
  const safeguardingOverdue = await attempt(() =>
    issueSafeguardingOverdueNotices(database),
  );
  const careOverdue = await attempt(() => issueCareOverdueNotices(database));
  const counts = [];
  for (const statement of [
    'SELECT becomuna_auth.issue_calendar_reminders($1) AS issued',
    'SELECT becomuna_auth.issue_assignment_due_reminders($1) AS issued',
    'SELECT becomuna_auth.record_due_missing_work($1) AS issued',
    'SELECT becomuna_auth.issue_site_compliance_reminders($1) AS issued',
  ])
    counts.push(
      await attempt(() =>
        database.run({ readOnly: false }, async (sql) => {
          const result = await sql.query<{ issued: number }>(statement, [
            calendarReminderBatch,
          ]);
          return result.rows[0]?.issued ?? 0;
        }),
      ),
    );
  return {
    safeguardingOverdue,
    careOverdue,
    reminders: counts.reduce((sum, count) => sum + count, 0),
    backlog: [safeguardingOverdue, careOverdue, ...counts].some(
      (count) => count >= calendarReminderBatch,
    ),
    failures,
  };
}

const emptyEmailPass = () => ({
  claimed: 0,
  skipped: 0,
  attempted: 0,
  accepted: 0,
  rejected: 0,
  unconfirmed: 0,
  unrecorded: 0,
  stopped: false,
});

/** In-app work and push are independent of email configuration and failure.
 * Each lane finishes independently; failures are reported after all lanes
 * have had their chance. The caller retries without replaying accepted sends. */
export async function runDispatchPass(
  database: Database,
  options: DispatchPassOptions,
) {
  const { provider, origin, unsubscribeOrigin, notifications, push } = options;
  const reminder =
    options.reminders === false
      ? {
          safeguardingOverdue: 0,
          careOverdue: 0,
          reminders: 0,
          backlog: false,
          failures: [],
        }
      : await runReminderPass(database, options.stopping);
  const failures = [...reminder.failures];
  let campaigns = emptyEmailPass();
  let notificationResult: ReturnType<typeof emptyEmailPass> | undefined;
  let digestResult: ReturnType<typeof emptyEmailPass> | undefined;
  let guestResult: ReturnType<typeof emptyEmailPass> | undefined;
  let digestsAssembled = 0;
  // Push is independent from email and runs first so a large campaign cannot
  // delay safety/security delivery.
  let pushResult:
    Awaited<ReturnType<typeof dispatchNotificationPushes>> | undefined;
  if (push && !options.stopping?.()) {
    try {
      pushResult = await dispatchNotificationPushes(
        database,
        push,
        options.limit,
      );
    } catch (error) {
      failures.push(error);
    }
  }
  // A stopping pass claims nothing, yet each configured lane still reports its
  // empty result; null means the lane is not configured or was not reached.
  if (provider && origin) {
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
    try {
      campaigns = await send(
        createCampaignDispatchRepository(database, {
          origin,
          ...(unsubscribeOrigin ? { unsubscribeOrigin } : {}),
        }),
      );
      if (notifications && !campaigns.stopped) {
        notificationResult = await send(
          createNotificationDispatchRepository(database, notifications),
        );
        if (!notificationResult.stopped) {
          if (!options.stopping?.())
            digestsAssembled = await assembleNotificationDigests(
              database,
              digestAssemblyBatch,
            );
          digestResult = await send(
            createNotificationDigestRepository(database, notifications),
          );
          if (!digestResult.stopped)
            guestResult = await send(
              createGuestInvitationDispatchRepository(database, notifications),
            );
        }
      }
    } catch (error) {
      failures.push(error);
    }
  }
  if (failures.length)
    throw new AggregateError(failures, 'Communications lanes failed');
  return {
    safeguardingOverdue: reminder.safeguardingOverdue,
    careOverdue: reminder.careOverdue,
    reminders: reminder.reminders,
    reminderBacklog: reminder.backlog,
    campaigns,
    notifications: notificationResult ?? null,
    digestsAssembled,
    digests: digestResult ?? null,
    guestInvitations: guestResult ?? null,
    pushes: pushResult ?? null,
  };
}

type PassResult = Awaited<ReturnType<typeof runDispatchPass>>;
export type DispatchPassResult = Omit<PassResult, 'reminderBacklog'> & {
  reminderBacklog?: boolean;
};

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
