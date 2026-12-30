import { createDatabase } from './foundation/database.js';
import { loadEmailProvider } from './modules/communications/configuration.js';
import {
  communicationsLaneFailures,
  dispatchPassInterrupted,
  runDispatchPass,
} from './modules/communications/dispatch-pass.js';
import {
  apiOriginSetting,
  notificationEmailSettings,
  webOriginSetting,
} from './modules/communications/notification-dispatch-repository.js';
import { webPushSettings } from './modules/communications/web-push.js';
import { campaignWorkerTarget } from './modules/communications/worker-configuration.js';

/** One pass from the command line, under the restricted worker login. */
async function run() {
  const target = campaignWorkerTarget(process.env);
  const provider = loadEmailProvider(process.env);
  if (!provider) throw new Error('Email transport is unavailable');
  const notifications = notificationEmailSettings(process.env);
  // Campaign email always carries an unsubscribe link, so it needs the origin.
  const origin = webOriginSetting(process.env);
  if (!origin) throw new Error('Campaign email requires BECOMUNA_WEB_ORIGIN');
  const unsubscribeOrigin = apiOriginSetting(process.env);
  const push = webPushSettings(process.env);
  const database = createDatabase(target.database);
  try {
    const result = await runDispatchPass(database, {
      provider,
      origin,
      unsubscribeOrigin,
      notifications,
      push,
      limit: target.limit,
    });
    process.stdout.write(JSON.stringify(result) + '\n');
    if (dispatchPassInterrupted(result)) process.exitCode = 1;
  } finally {
    await database.close();
  }
}

try {
  await run();
} catch (error) {
  const lanes = communicationsLaneFailures(error).map(({ lane }) => lane);
  process.stderr.write(
    lanes.length
      ? `Communications dispatch pass failed: ${lanes.join(', ')}.\n`
      : 'Communications dispatch pass failed.\n',
  );
  process.exitCode = 1;
}
