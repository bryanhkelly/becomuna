import { randomUUID } from 'node:crypto';
import { createDatabase } from '../../../src/foundation/database.js';
import { dispatchCampaignEmails } from '../../../src/modules/communications/dispatch-worker.js';
import { createNotificationDispatchRepository } from '../../../src/modules/communications/notification-dispatch-repository.js';
import type { DisposableApi } from './disposable-api.js';

/** A connection with the role the API sends email and reminders with. */
export function sendingDatabase(database: DisposableApi['database']) {
  // The API login takes this role for a sending pass.
  database.read(
    `GRANT becomuna_api_email TO becomuna_api_runtime WITH INHERIT FALSE, SET TRUE`,
  );
  const url = new URL(database.runtimeUrl);
  return createDatabase({
    connectionString: database.runtimeUrl,
    databaseName: url.pathname.slice(1),
    runtimeRole: decodeURIComponent(url.username),
    appRole: 'becomuna_api_email',
    poolMax: 1,
  });
}

/** An invitation goes again only some time after the last email. */
export function ageProgramInvitationEmail(database: DisposableApi['database']) {
  database.read(
    `UPDATE calendar_guest_deliveries SET created_at=created_at-interval '1 hour'
     WHERE program_invitation_id IS NOT NULL`,
  );
}

/**
 * Sends the waiting notification email with the role the API sends with, and
 * returns what a mail provider would have received. Email that waits for its
 * notice to be read in the app counts as having waited.
 */
export async function sendNotificationEmail(
  database: DisposableApi['database'],
) {
  database.read(
    `UPDATE notification_deliveries SET created_at=now()-interval '20 minutes'
     WHERE channel='email' AND state='queued'`,
  );
  const sender = sendingDatabase(database);
  const sent: { to: string; subject: string; text: string }[] = [];
  try {
    await dispatchCampaignEmails(
      createNotificationDispatchRepository(sender, {
        sender: 'notify@example.test',
        origin: 'https://app.example.test',
      }),
      {
        name: 'controlled',
        send: ({ to, subject, text }) => {
          sent.push({ to, subject, text });
          return Promise.resolve({
            state: 'accepted',
            provider: 'controlled',
            reference: randomUUID(),
          });
        },
      },
    );
  } finally {
    await sender.close();
  }
  return sent;
}

/** Stands in for waiting: the last email asking for a reference is days old. */
export function ageReferenceEmail(
  run: (sql: string) => string,
  referenceId: string,
  days: number,
) {
  run(
    `UPDATE calendar_guest_deliveries SET created_at=now()-interval '${days} days'
      WHERE reference_id='${referenceId}'`,
  );
}

/** Stands in for waiting: the seat held for this person was not taken in time. */
export function lapseSeatHold(run: (sql: string) => string, personId: string) {
  run(
    `UPDATE seat_reservations r SET expires_at=now()-interval '1 minute'
       FROM waitlist_entries e
      WHERE e.id=r.waitlist_id AND e.person_id='${personId}' AND r.state='held'`,
  );
}
