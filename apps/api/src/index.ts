import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { createDatabase } from './foundation/database.js';
import { runDispatchPass } from './modules/communications/dispatch-pass.js';
import {
  apiEmailSettings,
  apiReminderEnabled,
  startEmailLoop,
  type EmailLoop,
} from './modules/communications/email-loop.js';

import { webPushSettings } from './modules/communications/web-push.js';

const config = loadConfig();
let emailLoop: EmailLoop | undefined;
const app = await createApp(config, { afterWrite: () => emailLoop?.wake() });

/** Queued email goes out from this process, on its own connection and role. */
function startQueuedEmail() {
  const email = apiEmailSettings(config);
  const reminders = apiReminderEnabled(config);
  let push: ReturnType<typeof webPushSettings>;
  if (reminders || 'options' in email) {
    try {
      push = webPushSettings(process.env);
    } catch {
      app.log.warn('Web push settings are invalid; other jobs remain enabled.');
    }
  }
  if ('off' in email) {
    app.log[email.problem ? 'error' : 'info'](
      { reason: email.off },
      'Queued email is not sent by this API.',
    );
  }
  if ((!reminders && 'off' in email && !push) || !config.DATABASE_URL) return;
  const database = createDatabase({
    connectionString: config.DATABASE_URL,
    runtimeRole: config.RUNTIME_ROLE,
    appRole: 'becomuna_api_email',
    poolMax: 2,
    ...(config.DATABASE_NAME ? { databaseName: config.DATABASE_NAME } : {}),
  });
  // Keep independent timers: a slow email provider cannot delay the next
  // due-reminder pass. Provider I/O occurs outside database transactions.
  const deliveryLoop =
    'options' in email || push
      ? startEmailLoop(
          (stopping) =>
            runDispatchPass(database, {
              ...('options' in email ? email.options : { limit: 20 }),
              reminders: false,
              push,
              stopping,
            }),
          app.log,
        )
      : undefined;
  const reminderLoop = reminders
    ? startEmailLoop(async (stopping) => {
        const result = await runDispatchPass(database, { limit: 20, stopping });
        if (
          result.reminders ||
          result.safeguardingOverdue ||
          result.careOverdue
        )
          deliveryLoop?.wake();
        return result;
      }, app.log)
    : undefined;
  emailLoop = {
    wake: () => {
      reminderLoop?.wake();
      deliveryLoop?.wake();
    },
    stop: async () => {
      await Promise.all([reminderLoop?.stop(), deliveryLoop?.stop()]);
      await database.close();
    },
  };
  app.log.info(
    { email: 'options' in email, reminders, push: !!push },
    'Communications lanes started.',
  );
}

const shutdown = async (signal: NodeJS.Signals) => {
  app.log.info({ signal }, 'Shutting down');
  await Promise.all([app.close(), emailLoop?.stop()]);
  process.exitCode = 0;
};

process.once('SIGINT', () => void shutdown('SIGINT'));
process.once('SIGTERM', () => void shutdown('SIGTERM'));

try {
  await app.listen({ host: config.HOST, port: config.PORT });
  startQueuedEmail();
} catch (error: unknown) {
  app.log.fatal({ error }, 'API failed to start');
  process.exitCode = 1;
  await app.close();
}

export { createApp } from './app.js';
export { loadConfig, type Config } from './config.js';
