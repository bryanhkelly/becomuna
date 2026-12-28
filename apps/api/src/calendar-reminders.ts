import { createDatabase } from './foundation/database.js';
import {
  issueCareOverdueNotices,
  issueSafeguardingOverdueNotices,
} from './modules/communications/safeguarding-overdue.js';
import { campaignWorkerTarget } from './modules/communications/worker-configuration.js';

/** Upper bound on calendar reminders issued in one pass. */
const calendarReminderBatch = 500;

/**
 * One reminder pass as the communications worker: overdue safety,
 * health and support notices, then calendar reminders. It needs no email
 * provider: reminders are in-app notifications, and an opted-in one-day
 * reminder's email is queued for the next dispatch pass. Run it at least
 * every 15 minutes so one-hour reminders arrive on time.
 */
async function run() {
  const target = campaignWorkerTarget(process.env);
  const database = createDatabase(target.database);
  try {
    const safeguardingOverdue = await issueSafeguardingOverdueNotices(database);
    const careOverdue = await issueCareOverdueNotices(database);
    const issued = await database.run({ readOnly: false }, async (sql) => {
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
    process.stdout.write(
      JSON.stringify({ safeguardingOverdue, careOverdue, reminders: issued }) +
        '\n',
    );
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
