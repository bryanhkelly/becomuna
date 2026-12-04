import { createDatabase } from './foundation/database.js';
import { loadEmailProvider } from './modules/communications/configuration.js';
import { createCampaignDispatchRepository } from './modules/communications/dispatch-repository.js';
import { dispatchCampaignEmails } from './modules/communications/dispatch-worker.js';
import { campaignWorkerTarget } from './modules/communications/worker-configuration.js';

async function run() {
  const target = campaignWorkerTarget(process.env);
  const provider = loadEmailProvider(process.env);
  if (!provider) throw new Error('Email transport is unavailable');
  const database = createDatabase(target.database);
  try {
    const result = await dispatchCampaignEmails(
      createCampaignDispatchRepository(database),
      provider,
      target.limit,
    );
    process.stdout.write(JSON.stringify(result) + '\n');
    if (result.stopped || result.unrecorded > 0) process.exitCode = 1;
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
