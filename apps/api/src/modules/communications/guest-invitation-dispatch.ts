import type { Database } from '../../foundation/database.js';
import { optionalWorkerRow, workerRecorded } from '../../foundation/errors.js';
import { calendarFileDocument } from '../../foundation/calendar-file.js';
import {
  calendarSchedulingDocument,
  type CalendarSchedulingEvent,
} from '../../foundation/calendar-scheduling.js';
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

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/** Neutral, accessible message presentation; institutional branding belongs
 * to the website-template/brand work, not scheduling transport. */
function guestEmailHtml(
  title: string,
  lead: string,
  details: readonly string[],
  action: { label: string; url: string } | undefined,
  note: string,
  reason: string,
  stop: string,
): string {
  const h = escapeHtml;
  return [
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>',
    '<body style="margin:0;padding:24px;font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:#222;background:#fff">',
    '<main style="max-width:600px;margin:0 auto">',
    `<h1 style="font-size:24px;margin:0 0 16px">${h(title)}</h1>`,
    `<p>${h(lead)}</p>`,
    '<dl style="margin:24px 0">',
    ...details.map((line) => {
      const separator = line.indexOf(': ');
      return `<dt style="font-weight:bold">${h(line.slice(0, separator))}</dt><dd style="margin:0 0 12px">${h(line.slice(separator + 2))}</dd>`;
    }),
    '</dl>',
    ...(action
      ? [
          `<p><a href="${h(action.url)}" style="display:inline-block;padding:12px 18px;border:1px solid #222;color:#222;font-weight:bold">${h(action.label)}</a></p>`,
        ]
      : []),
    `<p>${h(note)}</p>`,
    '<hr style="border:0;border-top:1px solid #ddd;margin:24px 0">',
    `<p>${h(reason)}</p>`,
    `<p><a href="${h(stop)}">Stop invitation email</a></p>`,
    '</main></body></html>',
  ].join('');
}

/**
 * Immutable, authorized scheduling facts from the canonical delivery snapshot.
 * Only pass this after the transport has proven native scheduling MIME and
 * a verified REPLY route is configured for this organizer mailbox. Neither an
 * email attempt number nor the external recipient's name is a revision.
 */
export type GuestSchedulingSnapshot = Pick<
  CalendarSchedulingEvent,
  | 'revision'
  | 'organizerEmail'
  | 'attendeeEmail'
  | 'response'
  | 'description'
  | 'location'
>;

/** Subject, equivalent text and neutral HTML, and calendar file. */
export function guestEmail(
  kind: GuestEmailKind,
  content: GuestEmailContent,
  sequence: number,
  token: string,
  origin: string,
  scheduling?: Readonly<GuestSchedulingSnapshot>,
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
  const details = [
    `Starts: ${eventTime(content.startsAt, content.timezone)}`,
    `Ends: ${eventTime(content.endsAt, content.timezone)}`,
    `Time zone: ${content.timezone}`,
  ];
  const action = open
    ? {
        label: content.registered
          ? 'View registration or cancel'
          : 'View details and respond',
        url: link,
      }
    : undefined;
  // Registration is a different intent. Do not turn a signup confirmation
  // into a scheduling request that asks the recipient to accept again.
  const native = !content.registered && scheduling;
  const note = native
    ? open
      ? 'Respond in your calendar if it supports invitations, or use the link above.'
      : 'Your calendar may update automatically. If it does not, remove the event manually.'
    : open
      ? content.registered
        ? 'Use the attached calendar file to add or update this event. Manage your registration using the link above.'
        : 'Use the attached calendar file to add or update this event. Respond using the link above.'
      : 'The event is no longer on your invitation list. If you previously imported it, remove it from your calendar if necessary.';
  const reason = content.registered
    ? 'You received this because someone signed up with your email address. You do not need an account.'
    : 'You received this because someone using Becomuna entered your email address. You do not need an account.';
  const stop = guestEmailStopUrl(origin, token);
  return {
    subject: `${subject}: ${title}`,
    text: [
      lead,
      '',
      ...details,
      ...(action ? ['', `${action.label}: ${action.url}`] : []),
      '',
      note,
      '',
      reason,
      `Stop invitation email from Becomuna: ${stop}`,
    ].join('\n'),
    html: guestEmailHtml(title, lead, details, action, note, reason, stop),
    attachments: [
      {
        filename: 'invitation.ics',
        ...(native
          ? calendarSchedulingDocument({
              ...native,
              id: content.eventId,
              title,
              startsAt: new Date(content.startsAt),
              endsAt: new Date(content.endsAt),
              preparedAt: new Date(content.preparedAt),
              method: open ? 'REQUEST' : 'CANCEL',
            })
          : {
              contentType: 'text/calendar; charset=utf-8; method=PUBLISH',
              content: calendarFileDocument({
                id: content.eventId,
                title,
                startsAt: new Date(content.startsAt),
                endsAt: new Date(content.endsAt),
                preparedAt: new Date(content.preparedAt),
                sequence: scheduling?.revision ?? sequence,
                cancelled: !open,
              }),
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
