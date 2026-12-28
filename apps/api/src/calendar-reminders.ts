import { createDatabase } from './foundation/database.js';
import { runReminderPass } from './modules/communications/dispatch-pass.js';
import { campaignWorkerTarget } from './modules/communications/worker-configuration.js';

/** Provider-independent scheduled jobs, using the same independent transactions
 * as the API's communications pass. */
async function run() {
  const database = createDatabase(campaignWorkerTarget(process.env).database);
  try {
    const { failures, ...result } = await runReminderPass(database);
    process.stdout.write(
      JSON.stringify({ ...result, failed: failures.length }) + '\n',
    );
    if (failures.length) process.exitCode = 1;
  } finally {
    await database.close();
  }
}
try {
  await run();
} catch {
  process.stderr.write('Calendar reminder pass failed.\n');
  process.exitCode = 1;
}
