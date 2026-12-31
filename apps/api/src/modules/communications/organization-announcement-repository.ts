import type { Sql } from '../../foundation/database.js';

type Context = readonly [sessionId: string, digest: string];
export type AnnouncementPlaceKind =
  'organization' | 'site' | 'program' | 'class';
export type AnnouncementAudience = 'everyone' | 'learners' | 'staff';
export type AnnouncementPlace = { kind: AnnouncementPlaceKind; id: string };

/** The id of the place when it is of this kind. */
const placeId = (place: AnnouncementPlace, kind: AnnouncementPlaceKind) =>
  place.kind === kind ? place.id : null;

export function announcementPlaces(
  sql: Sql,
  organizationId: string,
  limit: number,
) {
  return sql.query<{
    kind: AnnouncementPlaceKind;
    id: string;
    name: string;
    detail: string | null;
  }>('SELECT * FROM becomuna_auth.announcement_places($1,$2)', [
    organizationId,
    limit,
  ]);
}

export function announcementReach(
  sql: Sql,
  organizationId: string,
  place: AnnouncementPlace,
  audience: AnnouncementAudience,
) {
  return sql.query<{ learners: number; family: number; staff: number }>(
    'SELECT * FROM becomuna_auth.announcement_reach($1,$2,$3,$4,$5)',
    [
      organizationId,
      placeId(place, 'site'),
      placeId(place, 'program'),
      placeId(place, 'class'),
      audience,
    ],
  );
}

export interface ManagedAnnouncementRow {
  announcement_id: string;
  kind: AnnouncementPlaceKind;
  place_id: string;
  place_name: string;
  audience: AnnouncementAudience;
  title: string;
  body: string;
  author_name: string;
  scheduled_for: Date | null;
  published_at: Date | null;
  withdrawn_at: Date | null;
}

export function managedAnnouncements(
  sql: Sql,
  organizationId: string,
  limit: number,
  after: string | null,
) {
  return sql.query<ManagedAnnouncementRow>(
    'SELECT * FROM becomuna_auth.list_organization_announcements($1,$2,$3)',
    [organizationId, limit, after],
  );
}

export function postAnnouncement(
  sql: Sql,
  context: Context,
  input: {
    organizationId: string;
    place: AnnouncementPlace;
    audience: AnnouncementAudience;
    announcementId: string;
    title: string;
    body: string;
    sendAt: string | null;
  },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.post_organization_announcement(
       $1,$2,$3,$4,$5,$6,$7,$8,$9,$10) AS id`,
    [
      ...context,
      input.organizationId,
      placeId(input.place, 'site'),
      placeId(input.place, 'program'),
      input.audience,
      input.announcementId,
      input.title,
      input.body,
      input.sendAt,
    ],
  );
}

export function withdrawAnnouncement(
  sql: Sql,
  context: Context,
  announcementId: string,
) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.withdraw_organization_announcement($1,$2,$3) AS id',
    [...context, announcementId],
  );
}

export function announcementReport(sql: Sql, announcementId: string) {
  return sql.query<{
    told: number;
    learners: number;
    family: number;
    staff: number;
    opened: number | null;
    muted: number;
    email: Record<string, number>;
    push: Record<string, number>;
  }>('SELECT * FROM becomuna_auth.announcement_report($1)', [announcementId]);
}

export function announcementPeople(
  sql: Sql,
  announcementId: string,
  limit: number,
  after: string | null,
) {
  return sql.query<{
    person_id: string;
    name: string;
    part: string;
    email: string;
    push: string;
  }>('SELECT * FROM becomuna_auth.announcement_people($1,$2,$3)', [
    announcementId,
    limit,
    after,
  ]);
}

export interface MyOrganizationAnnouncementRow {
  announcement_id: string;
  organization_id: string;
  organization_name: string;
  place_name: string;
  author_person_id: string;
  author_name: string;
  title: string;
  body: string;
  published_at: Date;
  is_own: boolean;
  notification_id: string | null;
  unread: boolean;
}

export function myOrganizationAnnouncements(
  sql: Sql,
  context: Context,
  limit: number,
  after: string | null,
) {
  return sql.query<MyOrganizationAnnouncementRow>(
    'SELECT * FROM becomuna_auth.list_my_organization_announcements($1,$2,$3,$4)',
    [...context, limit, after],
  );
}
