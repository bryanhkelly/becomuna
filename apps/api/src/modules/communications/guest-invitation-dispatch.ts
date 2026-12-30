import type { Database } from '../../foundation/database.js';
import { optionalWorkerRow, workerRecorded } from '../../foundation/errors.js';
import { calendarFileDocument } from '../../foundation/calendar-file.js';
import type { CampaignReceiptRepository } from './dispatch-receipts.js';
import type { CampaignDispatchRepository } from './dispatch-worker.js';
import {
  oneClickUnsubscribeHeaders,
  type NotificationEmailSettings,
} from './notification-dispatch-repository.js';

export type GuestEmailKind =
  'invitation' | 'update' | 'cancellation' | 'removal';

/** The event as the first attempt fixed it; retries send the same message. */
export interface GuestEmailContent {
  eventId: string;
  title: string;
  preparedAt: string;
  startsAt: string;
  endsAt: string;
  timezone: string;
  organizationName: string | null;
  organizerName: string | null;
}

/** One line for a subject or sentence; a title may hold line breaks. */
function oneLine(value: string): string {
  return value.replace(/[\s\p{Cc}]+/gu, ' ').trim();
}

function eventTime(value: string, timeZone: string): string {
  return new Intl.DateTimeFormat('en-US', {
    dateStyle: 'full',
    timeStyle: 'short',
    timeZone,
  }).format(new Date(value));
}

export function guestInvitationUrl(origin: string, token: string): string {
  return `${origin}/event-invitations/${encodeURIComponent(token)}`;
}

export function guestEmailStopUrl(origin: string, token: string): string {
  return `${origin}/unsubscribe/invitations/${encodeURIComponent(token)}`;
}

/** Subject, text and calendar file of one email to an outside guest. */
export function guestEmail(
  kind: GuestEmailKind,
  content: GuestEmailContent,
  sequence: number,
  token: string,
  origin: string,
) {
  const title = oneLine(content.title);
  const organizer = oneLine(content.organizerName ?? '') || 'The organizer';
  const from = content.organizationName
    ? `${organizer} (${oneLine(content.organizationName)})`
    : organizer;
  const open = kind === 'invitation' || kind === 'update';
  const link = guestInvitationUrl(origin, token);
  const lead = {
    invitation: `${from} invited you to ${title}.`,
    update: `${from} changed ${title}. These are the current details.`,
    cancellation: `${from} cancelled ${title}.`,
    removal: `${from} withdrew your invitation to ${title}.`,
  }[kind];
  const subject = {
    invitation: 'Invitation',
    update: 'Updated invitation',
    cancellation: 'Cancelled',
    removal: 'Invitation withdrawn',
  }[kind];
  return {
    subject: `${subject}: ${title}`,
    text: [
      lead,
      '',
      `Starts: ${eventTime(content.startsAt, content.timezone)}`,
      `Ends: ${eventTime(content.endsAt, content.timezone)}`,
      `Time zone: ${content.timezone}`,
      ...(open ? ['', `See the details and accept or decline: ${link}`] : []),
      '',
      open
        ? 'Open the attached file to add this to your calendar.'
        : 'Open the attached file to take this off your calendar.',
      '',
      'You received this because someone using Becomuna entered your email address. You do not need an account.',
      `Stop invitation email from Becomuna: ${guestEmailStopUrl(origin, token)}`,
    ].join('\n'),
    attachments: [
      {
        filename: 'invitation.ics',
        contentType: 'text/calendar; charset=utf-8; method=PUBLISH',
        content: calendarFileDocument({
          id: content.eventId,
          title,
          startsAt: new Date(content.startsAt),
          endsAt: new Date(content.endsAt),
          preparedAt: new Date(content.preparedAt),
          sequence,
          cancelled: !open,
          ...(open ? { url: link } : {}),
        }),
      },
    ],
  };
}

export type ReferenceEmailKind = 'reference_request' | 'reference_reminder';

export interface ReferenceEmailContent {
  applicantName: string;
  programName: string;
  organizationName: string;
  refereeName: string;
}

export function referenceRequestUrl(origin: string, token: string): string {
  return `${origin}/application-references/${encodeURIComponent(token)}`;
}

/** Subject and text of one email asking for a reference. */
export function referenceEmail(
  kind: ReferenceEmailKind,
  content: ReferenceEmailContent,
  token: string,
  origin: string,
) {
  const applicant = oneLine(content.applicantName);
  const place = `${oneLine(content.programName)} at ${oneLine(content.organizationName)}`;
  return {
    subject: `${kind === 'reference_reminder' ? 'Reminder: reference' : 'Reference'} for ${applicant}`,
    text: [
      `Hello ${oneLine(content.refereeName)},`,
      '',
      `${applicant} is applying to ${place} and named you as someone who can give a reference.`,
      '',
      `Write or decline the reference: ${referenceRequestUrl(origin, token)}`,
      '',
      'This link is yours alone, so do not forward it. The school reads what you write. It is not shown to the applicant on Becomuna.',
      '',
      'You received this because someone using Becomuna entered your email address. You do not need an account.',
      `Stop this kind of email from Becomuna: ${guestEmailStopUrl(origin, token)}`,
    ].join('\n'),
  };
}

const referenceKinds: readonly string[] = [
  'reference_request',
  'reference_reminder',
] satisfies ReferenceEmailKind[];

/** One claimed email: an event invitation, or a request for a reference. */
interface ClaimedEmail {
  attempt_id: string;
  provider: string;
  destination: string;
  sequence: number;
  access_token: string;
  idempotency_key: string;
}
type ClaimedMessage = ClaimedEmail &
  (
    | { kind: GuestEmailKind; content: GuestEmailContent }
    | { kind: ReferenceEmailKind; content: ReferenceEmailContent }
  );

function isReference(
  row: ClaimedMessage,
): row is Extract<ClaimedMessage, { kind: ReferenceEmailKind }> {
  return referenceKinds.includes(row.kind);
}

/** Guest email on the same worker connection and dispatch contract. */
export function createGuestInvitationDispatchRepository(
  database: Database,
  settings: NotificationEmailSettings,
): CampaignDispatchRepository & CampaignReceiptRepository {
  return {
    claimNext(claimId, provider) {
      return database.run({ readOnly: false }, async (sql) => {
        const result = await sql.query<{
          delivery_id: string;
          claim_id: string;
          expires_at: Date;
        }>('SELECT * FROM becomuna_auth.claim_calendar_guest_delivery($1,$2)', [
          claimId,
          provider,
        ]);
        const row = optionalWorkerRow(result.rows);
        return row
          ? {
              deliveryId: row.delivery_id,
              claimId: row.claim_id,
              expiresAt: row.expires_at,
            }
          : undefined;
      });
    },
    beginAttempt(claim, provider) {
      return database.run({ readOnly: false }, async (sql) => {
        const result = await sql.query<ClaimedMessage>(
          'SELECT * FROM becomuna_auth.begin_calendar_guest_delivery($1,$2,$3)',
          [claim.deliveryId, claim.claimId, provider],
        );
        const row = optionalWorkerRow(result.rows);
        return row
          ? {
              attemptId: row.attempt_id,
              provider: row.provider,
              message: {
                from: settings.sender,
                to: row.destination,
                headers: settings.unsubscribeOrigin
                  ? oneClickUnsubscribeHeaders(
                      settings.unsubscribeOrigin,
                      '/api/v1/public/event-invitation-email-stops',
                      row.access_token,
                    )
                  : {
                      'List-Unsubscribe': `<${guestEmailStopUrl(settings.origin, row.access_token)}>`,
                    },
                ...(isReference(row)
                  ? referenceEmail(
                      row.kind,
                      row.content,
                      row.access_token,
                      settings.origin,
                    )
                  : guestEmail(
                      row.kind,
                      row.content,
                      row.sequence,
                      row.access_token,
                      settings.origin,
                    )),
                deliveryId: claim.deliveryId,
                idempotencyKey: row.idempotency_key,
              },
            }
          : undefined;
      });
    },
    recordOutcome(claim, attemptId, outcome) {
      return database.run({ readOnly: false }, async (sql) => {
        const result = await sql.query<{ recorded: boolean }>(
          'SELECT becomuna_auth.record_calendar_guest_delivery_outcome($1,$2,$3,$4,$5,$6,$7) AS recorded',
          [
            claim.deliveryId,
            claim.claimId,
            attemptId,
            outcome.provider,
            outcome.state,
            outcome.state === 'accepted' ? outcome.reference : null,
            outcome.state === 'rejected' && outcome.retryable,
          ],
        );
        return workerRecorded(result.rows[0]?.recorded);
      });
    },
    recordReceipt(event) {
      return database.run({ readOnly: false }, async (sql) => {
        const result = await sql.query<{ recorded: boolean }>(
          'SELECT becomuna_auth.record_calendar_guest_delivery_receipt($1,$2,$3,$4,$5,$6) AS recorded',
          [
            event.deliveryId,
            event.provider,
            event.eventId,
            event.reference,
            event.occurredAt,
            event.state,
          ],
        );
        return workerRecorded(result.rows[0]?.recorded);
      });
    },
  };
}
