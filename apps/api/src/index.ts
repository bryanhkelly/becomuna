import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { createDatabase } from './foundation/database.js';
import { runDispatchPass } from './modules/communications/dispatch-pass.js';
import {
  apiEmailSettings,
  startEmailLoop,
  type EmailLoop,
} from './modules/communications/email-loop.js';

const config = loadConfig();
let emailLoop: EmailLoop | undefined;
const app = await createApp(config, { afterWrite: () => emailLoop?.wake() });

/** Queued email goes out from this process, on its own connection and role. */
function startQueuedEmail() {
  const email = apiEmailSettings(config);
  if ('off' in email) {
    app.log[email.problem ? 'error' : 'info'](
      { reason: email.off },
      'Queued email is not sent by this API.',
    );
    return;
  }
  if (!config.DATABASE_URL) return;
  const database = createDatabase({
    connectionString: config.DATABASE_URL,
    runtimeRole: config.RUNTIME_ROLE,
    appRole: 'becomuna_api_email',
    poolMax: 1,
    ...(config.DATABASE_NAME ? { databaseName: config.DATABASE_NAME } : {}),
  });
  const loop = startEmailLoop(
    (stopping) => runDispatchPass(database, { ...email.options, stopping }),
    app.log,
  );
  emailLoop = {
    wake: () => loop.wake(),
    stop: async () => {
      await loop.stop();
      await database.close();
    },
  };
  app.log.info(
    { webOrigin: email.options.origin },
    'Queued email is sent by this API.',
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
