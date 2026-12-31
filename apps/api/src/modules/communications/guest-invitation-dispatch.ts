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
  /** The guest signed up on a public page; nobody invited them. */
  registered?: boolean;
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
    invitation: content.registered
      ? `You signed up for ${title}${content.organizationName ? `, by ${oneLine(content.organizationName)}` : ''}.`
      : `${from} invited you to ${title}.`,
    update: `${from} changed ${title}. These are the current details.`,
    cancellation: `${from} cancelled ${title}.`,
    removal: content.registered
      ? `${from} took you off the list for ${title}.`
      : `${from} withdrew your invitation to ${title}.`,
  }[kind];
  const subject = {
    invitation: content.registered ? 'You signed up' : 'Invitation',
    update: content.registered ? 'New details' : 'Updated invitation',
    cancellation: 'Cancelled',
    removal: content.registered
      ? 'No longer signed up'
      : 'Invitation withdrawn',
  }[kind];
  return {
    subject: `${subject}: ${title}`,
    text: [
      lead,
      '',
      `Starts: ${eventTime(content.startsAt, content.timezone)}`,
      `Ends: ${eventTime(content.endsAt, content.timezone)}`,
      `Time zone: ${content.timezone}`,
      ...(open
        ? [
            '',
            content.registered
              ? `See the details, or say you cannot come: ${link}`
              : `See the details and accept or decline: ${link}`,
          ]
        : []),
      '',
      open
        ? 'Open the attached file to add this to your calendar.'
        : 'Open the attached file to take this off your calendar.',
      '',
      content.registered
        ? 'You received this because someone signed up with your email address. You do not need an account.'
        : 'You received this because someone using Becomuna entered your email address. You do not need an account.',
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

export type InquiryEmailKind =
  'inquiry_received' | 'program_opened' | 'program_closing';

/** The program as the first attempt fixed it. It holds nothing the person
 * wrote, because anyone can enter anyone's address on a public page. */
export interface InquiryEmailContent {
  programId: string;
  programTitle: string;
  organizationName: string;
  timezone: string;
  closesAt: string | null;
  startsAt: string | null;
  keepInformed: boolean;
}

export function programPageUrl(origin: string, programId: string): string {
  return `${origin}/public/programs/${encodeURIComponent(programId)}`;
}

export function programUpdatesStopUrl(origin: string, token: string): string {
  return `${origin}/unsubscribe/programs/${encodeURIComponent(token)}`;
}

/** Subject and text of one email to someone who asked about a program. */
export function inquiryEmail(
  kind: InquiryEmailKind,
  content: InquiryEmailContent,
  token: string,
  origin: string,
) {
  const program = oneLine(content.programTitle);
  const school = oneLine(content.organizationName);
  const day = (value: string) =>
    new Intl.DateTimeFormat('en-US', {
      dateStyle: 'full',
      timeZone: content.timezone,
    }).format(new Date(value));
  const starts = content.startsAt
    ? [`It starts on ${day(content.startsAt)}.`]
    : [];
  const closes = content.closesAt
    ? [
        `This closes on ${eventTime(content.closesAt, content.timezone)} (${content.timezone}).`,
      ]
    : [];
  const [subject, ...lead] = {
    inquiry_received: [
      `We received your message about ${program}`,
      `${school} received your message about ${program}. Someone there reads it and can reply to this address.`,
      ...(content.keepInformed
        ? [
            'We will email you when places open and before they close, and nothing else.',
          ]
        : []),
    ],
    program_opened: [
      `Places are open: ${program}`,
      `You asked to hear when places open in ${program} at ${school}. They are open now.`,
      ...starts,
      ...closes,
    ],
    program_closing: [
      `Places close soon: ${program}`,
      `You asked to hear before places close in ${program} at ${school}.`,
      ...closes,
      ...starts,
    ],
  }[kind];
  return {
    subject: subject ?? program,
    text: [
      ...lead,
      '',
      `${kind === 'inquiry_received' ? 'Read about the program' : 'Read more and take your place'}: ${programPageUrl(origin, content.programId)}`,
      '',
      'You received this because someone entered your email address on the page of this program. If it was not you, ignore this message or use the link below.',
      `Stop email about programs from ${school}: ${programUpdatesStopUrl(origin, token)}`,
    ].join('\n'),
  };
}

export type ProgramInvitationEmailKind =
  'program_invitation' | 'program_invitation_reminder';

/** The program and the invitation as the first attempt fixed them. */
export interface ProgramInvitationEmailContent {
  programName: string;
  organizationName: string;
  inviteeName: string;
  message: string | null;
  timezone: string;
  expiresAt: string;
}

export function programInvitationUrl(origin: string, token: string): string {
  return `${origin}/program-invitations/${encodeURIComponent(token)}`;
}

/** Subject and text of one email inviting someone to a program. */
export function programInvitationEmail(
  kind: ProgramInvitationEmailKind,
  content: ProgramInvitationEmailContent,
  token: string,
  origin: string,
) {
  const program = oneLine(content.programName);
  const school = oneLine(content.organizationName);
  // The invitation ends as its last day does, so that day is the one before.
  const lastDay = new Intl.DateTimeFormat('en-US', {
    dateStyle: 'full',
    timeZone: content.timezone,
  }).format(new Date(new Date(content.expiresAt).getTime() - 1));
  const note = content.message?.trim();
  return {
    subject: `${kind === 'program_invitation_reminder' ? 'Reminder: you are invited' : 'You are invited'} to ${program}`,
    text: [
      `Hello ${oneLine(content.inviteeName)},`,
      '',
      `${school} invites you to join ${program}.`,
      ...(note ? ['', note] : []),
      '',
      `See the program and accept: ${programInvitationUrl(origin, token)}`,
      '',
      `The invitation is open through ${lastDay}. To accept, sign in or create a free account with this email address.`,
      '',
      `You received this because someone at ${school} entered your email address.`,
      `Stop invitation email from Becomuna: ${guestEmailStopUrl(origin, token)}`,
    ].join('\n'),
  };
}

const programInvitationKinds: readonly string[] = [
  'program_invitation',
  'program_invitation_reminder',
] satisfies ProgramInvitationEmailKind[];

const inquiryKinds: readonly string[] = [
  'inquiry_received',
  'program_opened',
  'program_closing',
] satisfies InquiryEmailKind[];

const referenceKinds: readonly string[] = [
  'reference_request',
  'reference_reminder',
] satisfies ReferenceEmailKind[];

/** One claimed email: an event invitation, a request for a reference, news
 * for someone who asked about a program, or an invitation to one. */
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
    | { kind: InquiryEmailKind; content: InquiryEmailContent }
    | {
        kind: ProgramInvitationEmailKind;
        content: ProgramInvitationEmailContent;
      }
  );

function isReference(
  row: ClaimedMessage,
): row is Extract<ClaimedMessage, { kind: ReferenceEmailKind }> {
  return referenceKinds.includes(row.kind);
}

function isInquiry(
  row: ClaimedMessage,
): row is Extract<ClaimedMessage, { kind: InquiryEmailKind }> {
  return inquiryKinds.includes(row.kind);
}

function isProgramInvitation(
  row: ClaimedMessage,
): row is Extract<ClaimedMessage, { kind: ProgramInvitationEmailKind }> {
  return programInvitationKinds.includes(row.kind);
}

/** Subject, text and any file of a claimed email, and its stop page. */
function messageOf(row: ClaimedMessage, origin: string) {
  if (isReference(row))
    return referenceEmail(row.kind, row.content, row.access_token, origin);
  if (isInquiry(row))
    return inquiryEmail(row.kind, row.content, row.access_token, origin);
  if (isProgramInvitation(row))
    return programInvitationEmail(
      row.kind,
      row.content,
      row.access_token,
      origin,
    );
  return guestEmail(
    row.kind,
    row.content,
    row.sequence,
    row.access_token,
    origin,
  );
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
                      'List-Unsubscribe': `<${(isInquiry(row) ? programUpdatesStopUrl : guestEmailStopUrl)(settings.origin, row.access_token)}>`,
                    },
                ...messageOf(row, settings.origin),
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
