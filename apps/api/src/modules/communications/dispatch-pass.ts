import type { Database } from '../../foundation/database.js';
import { failureForLog } from '../../foundation/errors.js';
import { hasDatabaseFunction } from '../../foundation/installed-function.js';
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

/** The part of a pass that failed, so an outage names what is not going out. */
export class CommunicationsLaneError extends Error {
  constructor(
    readonly lane: string,
    cause: unknown,
  ) {
    super(`Communications lane failed: ${lane}`, { cause });
    this.name = 'CommunicationsLaneError';
  }
}

/** Each failed part of a pass with its own cause, for the log. */
export function communicationsLaneFailures(error: unknown) {
  if (!(error instanceof AggregateError)) return [];
  return error.errors
    .filter((item) => item instanceof CommunicationsLaneError)
    .map(({ lane, cause }) => ({ lane, err: failureForLog(cause) }));
}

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
  const failures: CommunicationsLaneError[] = [];
  const attempt = async (lane: string, job: () => Promise<number>) => {
    if (stopping?.()) return 0;
    try {
      return await job();
    } catch (error) {
      failures.push(new CommunicationsLaneError(lane, error));
      return 0;
    }
  };
  const safeguardingOverdue = await attempt('safeguarding notices', () =>
    issueSafeguardingOverdueNotices(database),
  );
  const careOverdue = await attempt('care notices', () =>
    issueCareOverdueNotices(database),
  );
  const counts = [];
  for (const [lane, statement] of [
    [
      'calendar reminders',
      'SELECT becomuna_auth.issue_calendar_reminders($1) AS issued',
    ],
    [
      'assignment reminders',
      'SELECT becomuna_auth.issue_assignment_due_reminders($1) AS issued',
    ],
    [
      'missing work',
      'SELECT becomuna_auth.record_due_missing_work($1) AS issued',
    ],
    [
      'site compliance reminders',
      'SELECT becomuna_auth.issue_site_compliance_reminders($1) AS issued',
    ],
    [
      'follow-up reminders',
      'SELECT becomuna_auth.issue_follow_up_reminders($1) AS issued',
    ],
    [
      'scheduled announcements',
      'SELECT becomuna_auth.publish_due_announcements($1) AS issued',
    ],
  ] as const)
    counts.push(
      await attempt(lane, () =>
        database.run({ readOnly: false }, async (sql) => {
          const result = await sql.query<{ issued: number }>(statement, [
            calendarReminderBatch,
          ]);
          return result.rows[0]?.issued ?? 0;
        }),
      ),
    );
  // Jobs of newer migrations, skipped until the database has them.
  for (const [lane, job] of [
    ['unclaimed seats', 'becomuna_auth.pass_on_unclaimed_seats'],
    ['inquiry emails', 'becomuna_auth.issue_inquiry_emails'],
  ] as const)
    counts.push(
      await attempt(lane, () =>
        database.run({ readOnly: false }, async (sql) => {
          if (!(await hasDatabaseFunction(sql, `${job}(integer)`))) return 0;
          const result = await sql.query<{ issued: number }>(
            `SELECT ${job}($1) AS issued`,
            [calendarReminderBatch],
          );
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
  const attempt = async <T>(lane: string, job: () => Promise<T>) => {
    try {
      return await job();
    } catch (error) {
      failures.push(new CommunicationsLaneError(lane, error));
      return undefined;
    }
  };
  let campaigns = emptyEmailPass();
  let notificationResult: ReturnType<typeof emptyEmailPass> | undefined;
  let digestResult: ReturnType<typeof emptyEmailPass> | undefined;
  let guestResult: ReturnType<typeof emptyEmailPass> | undefined;
  let digestsAssembled = 0;
  // Push is independent from email and runs first so a large campaign cannot
  // delay safety/security delivery.
  const pushResult =
    push && !options.stopping?.()
      ? await attempt('push', () =>
          dispatchNotificationPushes(database, push, options.limit),
        )
      : undefined;
  // A stopping pass claims nothing, yet each configured lane still reports its
  // empty result; null means the lane is not configured or was not reached.
  if (provider && origin) {
    const send = (lane: string, repository: CampaignDispatchRepository) =>
      attempt(lane, () =>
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
        ),
      );
    // A lane that failed leaves the next one its turn; only a provider that
    // stopped the batch ends email for this pass.
    campaigns =
      (await send(
        'campaign email',
        createCampaignDispatchRepository(database, {
          origin,
          ...(unsubscribeOrigin ? { unsubscribeOrigin } : {}),
        }),
      )) ?? campaigns;
    if (notifications && !campaigns.stopped) {
      notificationResult = await send(
        'notification email',
        createNotificationDispatchRepository(database, notifications),
      );
      if (!notificationResult?.stopped) {
        if (!options.stopping?.())
          digestsAssembled =
            (await attempt('notification summaries', () =>
              assembleNotificationDigests(database, digestAssemblyBatch),
            )) ?? 0;
        digestResult = await send(
          'summary email',
          createNotificationDigestRepository(database, notifications),
        );
        if (!digestResult?.stopped)
          guestResult = await send(
            'guest email',
            createGuestInvitationDispatchRepository(database, notifications),
          );
      }
    }
  }
  if (failures.length)
    throw new AggregateError(
      failures,
      `Communications lanes failed: ${failures.map(({ lane }) => lane).join(', ')}`,
    );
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
