import { createDatabase } from './foundation/database.js';
import { loadEmailProvider } from './modules/communications/configuration.js';
import { createCampaignDispatchRepository } from './modules/communications/dispatch-repository.js';
import { dispatchCampaignEmails } from './modules/communications/dispatch-worker.js';
import {
  createNotificationDispatchRepository,
  notificationEmailSettings,
  webOriginSetting,
} from './modules/communications/notification-dispatch-repository.js';
import { campaignWorkerTarget } from './modules/communications/worker-configuration.js';

/**
 * One worker pass, one role and one provider: campaign email, each with an
 * unsubscribe link, then
 * notification email when it is configured. The notification pass runs the
 * same bounded dispatch loop over notification_deliveries.
 */
async function run() {
  const target = campaignWorkerTarget(process.env);
  const provider = loadEmailProvider(process.env);
  if (!provider) throw new Error('Email transport is unavailable');
  const notifications = notificationEmailSettings(process.env);
  // Campaign email always carries an unsubscribe link, so it needs the origin.
  const origin = webOriginSetting(process.env);
  if (!origin) throw new Error('Campaign email requires BECOMUNA_WEB_ORIGIN');
  const database = createDatabase(target.database);
  try {
    const campaigns = await dispatchCampaignEmails(
      createCampaignDispatchRepository(database, { origin }),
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
    process.stdout.write(
      JSON.stringify({ campaigns, notifications: notificationResult ?? null }) +
        '\n',
    );
    if (
      campaigns.stopped ||
      campaigns.unrecorded > 0 ||
      notificationResult?.stopped ||
      (notificationResult?.unrecorded ?? 0) > 0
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
