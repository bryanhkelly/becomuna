import { createDatabase } from './foundation/database.js';
import { loadEmailProvider } from './modules/communications/configuration.js';
import { createCampaignDispatchRepository } from './modules/communications/dispatch-repository.js';
import { dispatchCampaignEmails } from './modules/communications/dispatch-worker.js';
import { createGuestInvitationDispatchRepository } from './modules/communications/guest-invitation-dispatch.js';
import {
  apiOriginSetting,
  assembleNotificationDigests,
  createNotificationDigestRepository,
  createNotificationDispatchRepository,
  notificationEmailSettings,
  webOriginSetting,
} from './modules/communications/notification-dispatch-repository.js';
import { dispatchNotificationPushes } from './modules/communications/notification-push-dispatch.js';
import { webPushSettings } from './modules/communications/web-push.js';
import { campaignWorkerTarget } from './modules/communications/worker-configuration.js';

/** Upper bound on calendar reminders issued in one pass. */
const calendarReminderBatch = 500;

/** Upper bound on notification summaries assembled in one pass. */
const digestAssemblyBatch = 200;

/**
 * One worker pass, one role and one provider: calendar reminders, campaign
 * email, each with an unsubscribe link, then notification email when it is
 * configured: single notification email, then the summaries whose time has
 * come, then invitations to outside calendar guests. These passes run the same bounded dispatch loop. Web
 * push follows when VAPID keys are configured.
 */
async function run() {
  const target = campaignWorkerTarget(process.env);
  const provider = loadEmailProvider(process.env);
  if (!provider) throw new Error('Email transport is unavailable');
  const notifications = notificationEmailSettings(process.env);
  // Campaign email always carries an unsubscribe link, so it needs the origin.
  const origin = webOriginSetting(process.env);
  if (!origin) throw new Error('Campaign email requires BECOMUNA_WEB_ORIGIN');
  // Optional: the public API origin turns on one-click unsubscribe.
  const unsubscribeOrigin = apiOriginSetting(process.env);
  // Optional: VAPID keys turn on web push.
  const push = webPushSettings(process.env);
  const database = createDatabase(target.database);
  try {
    // In-app calendar reminders are issued first, so an opted-in reminder's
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
      // Site compliance document reminders run in the same pass (0157).
      const compliance = await sql.query<{ issued: number }>(
        'SELECT becomuna_auth.issue_site_compliance_reminders($1) AS issued',
        [calendarReminderBatch],
      );
      return (
        (result.rows[0]?.issued ?? 0) +
        (due.rows[0]?.issued ?? 0) +
        (compliance.rows[0]?.issued ?? 0)
      );
    });
    const campaigns = await dispatchCampaignEmails(
      createCampaignDispatchRepository(database, {
        origin,
        ...(unsubscribeOrigin ? { unsubscribeOrigin } : {}),
      }),
      provider,
      target.limit,
    );
    const notificationResult =
      notifications && !campaigns.stopped
        ? await dispatchCampaignEmails(
            createNotificationDispatchRepository(database, notifications),
            provider,
            target.limit,
          )
        : undefined;
    const digestsAssembled =
      notifications && !campaigns.stopped && !notificationResult?.stopped
        ? await assembleNotificationDigests(database, digestAssemblyBatch)
        : 0;
    const digestResult =
      notifications && !campaigns.stopped && !notificationResult?.stopped
        ? await dispatchCampaignEmails(
            createNotificationDigestRepository(database, notifications),
            provider,
            target.limit,
          )
        : undefined;
    // Calendar email to outside guests, from the notification sender.
    const guestResult =
      notifications &&
      !campaigns.stopped &&
      !notificationResult?.stopped &&
      !digestResult?.stopped
        ? await dispatchCampaignEmails(
            createGuestInvitationDispatchRepository(database, notifications),
            provider,
            target.limit,
          )
        : undefined;
    // Push runs on its own: a stopped email pass does not hold back
    // emergency and security pushes.
    const pushResult = push
      ? await dispatchNotificationPushes(database, push, target.limit)
      : undefined;
    process.stdout.write(
      JSON.stringify({
        reminders,
        campaigns,
        notifications: notificationResult ?? null,
        digestsAssembled,
        digests: digestResult ?? null,
        guestInvitations: guestResult ?? null,
        pushes: pushResult ?? null,
      }) + '\n',
    );
    if (
      campaigns.stopped ||
      campaigns.unrecorded > 0 ||
      notificationResult?.stopped ||
      (notificationResult?.unrecorded ?? 0) > 0 ||
      digestResult?.stopped ||
      (digestResult?.unrecorded ?? 0) > 0 ||
      guestResult?.stopped ||
      (guestResult?.unrecorded ?? 0) > 0 ||
      pushResult?.stopped
    )
      process.exitCode = 1;
  } finally {
    await database.close();
  }
}

try {
  await run();
} catch {
  process.stderr.write('Communications dispatch pass failed.\n');
  process.exitCode = 1;
}
