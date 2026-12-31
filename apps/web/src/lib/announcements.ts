import type { paths } from '@becomuna/sdk';
import { formatDateTime } from './format.js';
import { formText } from './operation-draft.js';

type Read<Path extends keyof paths> = paths[Path] extends {
  get: { responses: { 200: { content: { 'application/json': infer Body } } } };
}
  ? Body
  : never;

export type AnnouncementPlace =
  Read<'/api/v1/organizations/{organizationId}/announcement-places'>['items'][number];
export type OrganizationAnnouncement =
  Read<'/api/v1/organizations/{organizationId}/announcements'>['items'][number];
export type AnnouncementReach =
  Read<'/api/v1/organizations/{organizationId}/announcement-reach'>;
export type AnnouncementReport =
  Read<'/api/v1/announcements/{announcementId}/report'>;
export type AnnouncementPerson =
  Read<'/api/v1/announcements/{announcementId}/people'>['items'][number];
export type DeliveryOutcome = AnnouncementPerson['email'];

export const audienceLabels: Record<
  OrganizationAnnouncement['audience'],
  string
> = {
  everyone: 'Everyone',
  learners: 'Learners and their guardians',
  staff: 'Staff',
};

const placeLabels: Record<AnnouncementPlace['kind'], string> = {
  organization: 'Whole organization',
  site: 'Site',
  program: 'Program',
  class: 'Class',
};

/** A place in the picker, with what kind it is, since names can repeat. */
export function placeOption(place: AnnouncementPlace) {
  return {
    value: `${place.kind}:${place.id}`,
    label: place.name,
    description: place.detail
      ? `${placeLabels[place.kind]} in ${place.detail}`
      : placeLabels[place.kind],
  };
}

/** The place a picker value names. */
export function readPlace(
  value: unknown,
): Pick<AnnouncementPlace, 'kind' | 'id'> | undefined {
  const [kind, id] = formText(value).split(':');
  return id && kind && Object.hasOwn(placeLabels, kind)
    ? { kind: kind as AnnouncementPlace['kind'], id }
    : undefined;
}

export function sentToText(
  item: Pick<OrganizationAnnouncement, 'place' | 'audience'>,
): string {
  return item.place.kind === 'organization'
    ? `${audienceLabels[item.audience]}, whole organization`
    : `${audienceLabels[item.audience]}, ${placeLabels[item.place.kind].toLowerCase()} ${item.place.name}`;
}

export function announcementStatus(
  item: Pick<
    OrganizationAnnouncement,
    'scheduledFor' | 'publishedAt' | 'withdrawnAt'
  >,
): { label: string; tone: 'success' | 'info' | 'neutral' } {
  if (item.withdrawnAt)
    return {
      label: item.publishedAt ? 'Withdrawn' : 'Cancelled',
      tone: 'neutral',
    };
  return item.publishedAt
    ? { label: 'Sent', tone: 'success' }
    : {
        label: `Goes out ${formatDateTime(item.scheduledFor)}`,
        tone: 'info',
      };
}

const people = (count: number, one: string, many: string) =>
  count ? [`${count.toLocaleString()} ${count === 1 ? one : many}`] : [];

/** Everyone an announcement reaches, by who they are. */
export function reachParts(reach: AnnouncementReach): string {
  return [
    ...people(reach.learners, 'learner', 'learners'),
    ...people(reach.family, 'guardian', 'guardians'),
    ...people(reach.staff, 'member of staff', 'members of staff'),
  ].join(', ');
}

export const outcomeLabels: Record<DeliveryOutcome, string> = {
  delivered: 'Delivered',
  sent: 'Sent, arrival not confirmed',
  waiting: 'Waiting to be sent',
  summary: 'In their summary email',
  read_first: 'Not needed, they read it in the app first',
  failed: 'Could not be delivered',
  unknown: 'Not known whether it was sent',
  no_address: 'No verified address or device',
  not_sent: 'Not sent',
  off: 'Not turned on',
};

/** An optional time to send at, which must still be ahead. */
export function sendAtError(value: unknown): string | undefined {
  const text = formText(value);
  if (!text) return undefined;
  const at = new Date(text).getTime();
  return !Number.isFinite(at) || at <= Date.now()
    ? 'Choose a time that is still ahead.'
    : undefined;
}
