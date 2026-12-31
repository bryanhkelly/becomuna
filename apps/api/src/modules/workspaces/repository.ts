import type { QueryResultRow } from 'pg';
import type { Sql } from '../../foundation/database.js';

export interface WorkspaceItemRow extends QueryResultRow {
  section: string;
  item_id: string;
  title: string;
  state: string;
  effective_at: Date | null;
  details: Record<string, unknown>;
}

export interface HighlightRow extends QueryResultRow {
  highlight_id: string;
  title: string;
  link: string | null;
  media_ref: string | null;
  position: number;
  effective_from: Date | null;
  effective_to: Date | null;
}

export function workspaceItems(sql: Sql, operationId: string | null) {
  return sql.query<WorkspaceItemRow>(
    `SELECT section, item_id, title, state, effective_at, details
     FROM becomuna_auth.actor_workspace_items($1)
     ORDER BY section, effective_at NULLS LAST, item_id`,
    [operationId],
  );
}

/** One waiting item, exactly as `becomuna_auth.my_work_items` builds it. */
export interface WorkItem {
  key: string;
  kind: string;
  role: string;
  urgency: string;
  recordId: string | null;
  title: string | null;
  context: string | null;
  state: string | null;
  count: number | null;
  total: number | null;
  dueAt: string | null;
  dueOn: string | null;
  since: string | null;
  personId: string | null;
  personName: string | null;
  organizationId: string | null;
  organizationName: string | null;
  operationId: string | null;
  classId: string | null;
  deploymentId: string | null;
  siteId: string | null;
  launchId: string | null;
  /** Where the item stands in the order, for the next page only. */
  dated: boolean;
  at: string | null;
}

export interface WorkKindCount {
  kind: string;
  count: number;
  overdue: number;
  today: number;
  upcoming: number;
  waiting: number;
}

export function workItems(
  sql: Sql,
  query: {
    sessionId: string;
    digest: string;
    operationId: string | null;
    siteOnly: boolean;
    today: string;
    startsAt: string;
    endsAt: string;
    kind: string | null;
    limit: number;
    after: readonly (string | boolean | null)[];
  },
) {
  return sql.query<
    QueryResultRow & { items: WorkItem[]; counts: WorkKindCount[] }
  >(
    `SELECT items, counts
     FROM becomuna_auth.my_work_items($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
    [
      query.sessionId,
      query.digest,
      query.operationId,
      query.siteOnly,
      query.today,
      query.startsAt,
      query.endsAt,
      query.kind,
      query.limit,
      ...query.after,
    ],
  );
}

export function dashboardHighlights(sql: Sql) {
  return sql.query<HighlightRow>(
    `SELECT highlight_id, title, link, media_ref, sort_position AS position,
            effective_from, effective_to
     FROM becomuna_auth.actor_dashboard_highlights()`,
  );
}

export interface PersonalClassParticipationRow extends QueryResultRow {
  class_enrollment_id: string;
  class_id: string;
  title: string;
  enrollment_state: string;
  credit_mode: string;
  delivery_mode: string;
  operation_id: string;
  deployment_id: string;
  starts_at: Date | null;
  ends_at: Date | null;
}

export function personalClassParticipation(
  sql: Sql,
  limit: number,
  after: string | null,
) {
  return sql.query<PersonalClassParticipationRow>(
    `SELECT class_enrollment_id, class_id, title, enrollment_state, credit_mode,
            delivery_mode, operation_id, deployment_id, starts_at, ends_at
     FROM becomuna_auth.my_classes($1, $2)`,
    [limit, after],
  );
}

export interface PersonalEventRow extends QueryResultRow {
  registration_id: string;
  event_id: string;
  calendar_event_id: string;
  title: string;
  registration_state: string;
  event_state: string;
  organization_id: string;
  organization_name: string;
  operation_id: string;
  starts_at: Date;
  ends_at: Date;
  timezone: string;
}

export function personalEvents(sql: Sql, limit: number, after: string | null) {
  return sql.query<PersonalEventRow>(
    `SELECT registration_id, event_id, calendar_event_id, title,
            registration_state, event_state, organization_id,
            organization_name, operation_id, starts_at, ends_at, timezone
     FROM becomuna_auth.my_event_participation($1, $2)`,
    [limit, after],
  );
}

export interface PersonalCalendarRow extends QueryResultRow {
  event_id: string;
  source_id: string | null;
  calendar_id: string | null;
  title: string;
  source_kind:
    | 'learning'
    | 'teaching'
    | 'event'
    | 'conference'
    | 'supervision'
    | 'personal'
    | 'closure'
    | 'due'
    | 'family';
  event_state: string;
  organization_id: string | null;
  organization_name: string | null;
  operation_id: string | null;
  starts_at: Date;
  ends_at: Date;
  timezone: string;
  organizer_person_id: string | null;
  participant_id: string | null;
  response_state: 'invited' | 'accepted' | 'declined' | 'tentative' | null;
  responded_at: Date | null;
}

export function personalCalendar(
  sql: Sql,
  start: string,
  end: string,
  limit: number,
  after: string | null,
) {
  return sql.query<PersonalCalendarRow>(
    `SELECT event_id, source_id, calendar_id, title, source_kind, event_state,
            organization_id, organization_name, operation_id,
            starts_at, ends_at, timezone, organizer_person_id,
            participant_id, response_state, responded_at
     FROM becomuna_auth.my_calendar_range($1, $2, $3, $4)`,
    [start, end, limit, after],
  );
}

/** Which entries have Becomuna-hosted video the person may join (0171). */
export function personalCalendarOnlineMeetings(
  sql: Sql,
  sessionId: string,
  digest: string,
  eventIds: string[],
) {
  return sql.query<{
    event_id: string;
    kind: 'event' | 'appointment' | 'study_group';
  }>(
    'SELECT event_id, kind FROM becomuna_auth.my_calendar_online_meetings($1,$2,$3::uuid[])',
    [sessionId, digest, eventIds],
  );
}

export interface PersonalCalendarParticipant {
  id: string;
  personId: string;
  personName: string;
  role: 'organizer' | 'invitee' | 'registrant';
  responseState: 'invited' | 'accepted' | 'declined' | 'tentative';
  respondedAt: string | null;
}

export interface PersonalCalendarEventRow extends QueryResultRow {
  event_id: string;
  calendar_id: string;
  title: string;
  event_state: string;
  organization_id: string | null;
  organization_name: string | null;
  operation_id: string | null;
  starts_at: Date;
  ends_at: Date;
  timezone: string;
  organizer_person_id: string;
  participants: PersonalCalendarParticipant[];
}

const personalEventColumns = `event_id, calendar_id, title, event_state,
  organization_id, organization_name, operation_id, starts_at, ends_at,
  timezone, organizer_person_id, participants`;

export function personalCalendarEvent(sql: Sql, eventId: string) {
  return sql.query<PersonalCalendarEventRow>(
    `SELECT ${personalEventColumns}
     FROM becomuna_auth.my_calendar_event($1)`,
    [eventId],
  );
}

export function createPersonalCalendarEvent(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    operationId?: string;
    eventId: string;
    title: string;
    startsAt: string;
    endsAt: string;
    timezone: string;
    inviteePersonIds: string[];
  },
) {
  return sql.query<PersonalCalendarEventRow>(
    `SELECT ${personalEventColumns}
     FROM becomuna_auth.create_my_calendar_event($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      input.sessionId,
      input.digest,
      input.operationId ?? null,
      input.eventId,
      input.title,
      input.startsAt,
      input.endsAt,
      input.timezone,
      input.inviteePersonIds,
    ],
  );
}

export type CalendarRelationKind = 'organization' | 'program' | 'class';

export interface CalendarRelationRow extends QueryResultRow {
  kind: CalendarRelationKind;
  id: string;
  label: string;
}

/** What an appointment the person takes part in is related to, if anything. */
export function personalCalendarEventRelation(sql: Sql, eventId: string) {
  return sql.query<CalendarRelationRow>(
    `SELECT kind, id, label
     FROM becomuna_auth.my_calendar_event_relation($1)`,
    [eventId],
  );
}

export function personalCalendarRelations(sql: Sql, query: string | undefined) {
  return sql.query<CalendarRelationRow & { organization_name: string }>(
    `SELECT kind, id, label, organization_name
     FROM becomuna_auth.my_calendar_relations($1, 50)`,
    [query ?? null],
  );
}

export function relatePersonalCalendarEvents(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    eventIds: string[];
    relatedTo: { kind: CalendarRelationKind; id: string } | null;
  },
) {
  return sql.query<{ changed: number }>(
    `SELECT becomuna_auth.relate_my_calendar_events($1, $2, $3::uuid[], $4, $5)
       AS changed`,
    [
      input.sessionId,
      input.digest,
      input.eventIds,
      input.relatedTo?.kind ?? null,
      input.relatedTo?.id ?? null,
    ],
  );
}

export function searchPersonalCalendarInvitees(
  sql: Sql,
  input: { operationId?: string; query: string },
) {
  return sql.query<{ person_id: string; display_name: string }>(
    `SELECT person_id, display_name
     FROM becomuna_auth.personal_calendar_invitee_search($1, $2, 10)`,
    [input.operationId ?? null, input.query],
  );
}

export function changePersonalCalendarEvent(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    eventId: string;
    expectedStartsAt: string;
    expectedEndsAt: string;
    title: string;
    startsAt: string;
    endsAt: string;
  },
) {
  return sql.query<PersonalCalendarEventRow>(
    `SELECT ${personalEventColumns}
     FROM becomuna_auth.change_my_calendar_event($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      input.sessionId,
      input.digest,
      input.eventId,
      input.expectedStartsAt,
      input.expectedEndsAt,
      input.title,
      input.startsAt,
      input.endsAt,
    ],
  );
}

export interface CalendarGuestRow extends QueryResultRow {
  guest_id: string;
  email: string;
  response_state: 'invited' | 'accepted' | 'declined' | 'tentative';
  responded_at: Date | null;
  email_state: 'waiting' | 'queued' | 'sent' | 'not_delivered';
}

/** Whether the actor organizes the event; guests are listed only then. */
export function calendarGuestEvent(sql: Sql, eventId: string) {
  return sql.query<{ event_id: string | null }>(
    `SELECT becomuna_auth.calendar_guest_event($1) AS event_id`,
    [eventId],
  );
}

export function calendarEventGuests(sql: Sql, eventId: string) {
  return sql.query<CalendarGuestRow>(
    `SELECT guest_id, email, response_state, responded_at, email_state
     FROM becomuna_auth.calendar_event_guests($1)`,
    [eventId],
  );
}

export function inviteCalendarGuest(
  sql: Sql,
  input: { sessionId: string; digest: string; eventId: string; email: string },
) {
  return sql.query<{ invited_person_id: string | null }>(
    `SELECT invited_person_id
     FROM becomuna_auth.invite_calendar_guest($1, $2, $3, $4)`,
    [input.sessionId, input.digest, input.eventId, input.email],
  );
}

export function removeCalendarGuest(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    eventId: string;
    guestId: string;
  },
) {
  return sql.query(
    `SELECT becomuna_auth.remove_calendar_guest($1, $2, $3, $4)`,
    [input.sessionId, input.digest, input.eventId, input.guestId],
  );
}

export interface GuestInvitationRow extends QueryResultRow {
  event_id: string;
  title: string;
  description: string | null;
  event_state: 'scheduled' | 'cancelled' | 'completed';
  starts_at: Date;
  ends_at: Date;
  timezone: string;
  organizer_name: string | null;
  organization_name: string | null;
  location_name: string | null;
  meeting_url: string | null;
  response_state: 'invited' | 'accepted' | 'declined' | 'tentative';
  can_respond: boolean;
}

export function guestInvitation(sql: Sql, token: string) {
  return sql.query<GuestInvitationRow>(
    `SELECT event_id, title, description, event_state, starts_at, ends_at,
            timezone, organizer_name, organization_name, location_name,
            meeting_url, response_state, can_respond
     FROM becomuna_auth.calendar_guest_invitation($1)`,
    [token],
  );
}

export function answerGuestInvitation(
  sql: Sql,
  token: string,
  response: 'accepted' | 'declined' | 'tentative',
) {
  return sql.query(
    `SELECT becomuna_auth.answer_calendar_guest_invitation($1, $2)`,
    [token, response],
  );
}

export function invitePersonalCalendarEventPerson(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    eventId: string;
    personId: string;
  },
) {
  return sql.query<PersonalCalendarEventRow>(
    `SELECT ${personalEventColumns}
     FROM becomuna_auth.invite_my_calendar_event_person($1, $2, $3, $4)`,
    [input.sessionId, input.digest, input.eventId, input.personId],
  );
}

export function removePersonalCalendarEventInvitee(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    eventId: string;
    personId: string;
  },
) {
  return sql.query<PersonalCalendarEventRow>(
    `SELECT ${personalEventColumns}
     FROM becomuna_auth.remove_my_calendar_event_invitee($1, $2, $3, $4)`,
    [input.sessionId, input.digest, input.eventId, input.personId],
  );
}

export function cancelPersonalCalendarEvent(
  sql: Sql,
  input: { sessionId: string; digest: string; eventId: string },
) {
  return sql.query<PersonalCalendarEventRow>(
    `SELECT ${personalEventColumns}
     FROM becomuna_auth.cancel_my_calendar_event($1, $2, $3)`,
    [input.sessionId, input.digest, input.eventId],
  );
}

export function respondPersonalCalendarInvitation(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    eventId: string;
    response: 'accepted' | 'declined' | 'tentative';
  },
) {
  return sql.query<PersonalCalendarEventRow>(
    `SELECT ${personalEventColumns}
     FROM becomuna_auth.respond_my_calendar_invitation($1, $2, $3, $4)`,
    [input.sessionId, input.digest, input.eventId, input.response],
  );
}

export function myCalendarFeed(sql: Sql) {
  return sql.query<{ feed_id: string; created_at: Date }>(
    'SELECT feed_id, created_at FROM becomuna_auth.my_calendar_feed()',
  );
}

export function replaceMyCalendarFeed(
  sql: Sql,
  input: { sessionId: string; digest: string; tokenSha256: string },
) {
  return sql.query<{ feed_id: string; created_at: Date }>(
    `SELECT feed_id, created_at
     FROM becomuna_auth.replace_my_calendar_feed($1, $2, $3)`,
    [input.sessionId, input.digest, input.tokenSha256],
  );
}

export function revokeMyCalendarFeed(
  sql: Sql,
  input: { sessionId: string; digest: string },
) {
  return sql.query<{ revoked: boolean }>(
    'SELECT becomuna_auth.revoke_my_calendar_feed($1, $2) AS revoked',
    [input.sessionId, input.digest],
  );
}

export interface CalendarFeedRow extends QueryResultRow {
  event_id: string;
  title: string;
  source_kind: string;
  event_state: string;
  organization_name: string | null;
  starts_at: Date;
  ends_at: Date;
}

export function calendarFeedEvents(sql: Sql, tokenSha256: string) {
  return sql.query<CalendarFeedRow>(
    `SELECT event_id, title, source_kind, event_state, organization_name,
            starts_at, ends_at
     FROM becomuna_auth.calendar_feed_events($1)`,
    [tokenSha256],
  );
}

export interface CalendarSeriesOccurrenceRow {
  series_id: string;
  sequence: number;
  event_id: string;
  starts_at: Date;
  ends_at: Date;
}

export function createPersonalCalendarSeries(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    operationId?: string;
    seriesId: string;
    title: string;
    startsAt: string;
    endsAt: string;
    timezone: string;
    inviteePersonIds: string[];
    frequency: 'daily' | 'weekly' | 'monthly';
    interval: number;
    count: number;
  },
) {
  return sql.query<CalendarSeriesOccurrenceRow>(
    `SELECT series_id, sequence, event_id, starts_at, ends_at
     FROM becomuna_auth.create_my_calendar_series(
       $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
    [
      input.sessionId,
      input.digest,
      input.operationId ?? null,
      input.seriesId,
      input.title,
      input.startsAt,
      input.endsAt,
      input.timezone,
      input.inviteePersonIds,
      input.frequency,
      input.interval,
      input.count,
    ],
  );
}

export function personalCalendarEventSeries(sql: Sql, eventId: string) {
  return sql.query<{
    series_id: string;
    frequency: 'daily' | 'weekly' | 'monthly';
    interval_count: number;
    occurrence_count: number;
    sequence: number;
    scheduled_following: number;
  }>(
    `SELECT series_id, frequency, interval_count, occurrence_count, sequence,
       scheduled_following
     FROM becomuna_auth.my_calendar_event_series($1)`,
    [eventId],
  );
}

export function cancelPersonalCalendarSeriesFrom(
  sql: Sql,
  input: { sessionId: string; digest: string; eventId: string },
) {
  return sql.query<{ cancelled: number }>(
    `SELECT becomuna_auth.cancel_my_calendar_series_from($1, $2, $3)
       AS cancelled`,
    [input.sessionId, input.digest, input.eventId],
  );
}

export interface WorkspaceCalendarRow {
  row_key: string;
  record_id: string;
  event_id: string | null;
  source_kind:
    | 'learning'
    | 'teaching'
    | 'facilitation'
    | 'conference'
    | 'supervision'
    | 'closure'
    | 'due';
  class_id: string | null;
  delivery_mode: string | null;
  title: string;
  record_state: string;
  starts_at: Date;
  ends_at: Date;
  timezone: string;
}

export function workspaceCalendar(
  sql: Sql,
  input: {
    operationId: string;
    startsAt: string;
    endsAt: string;
    limit: number;
    after: string | null;
  },
) {
  return sql.query<WorkspaceCalendarRow>(
    `SELECT row_key, record_id, event_id, source_kind, class_id, delivery_mode,
       title, record_state, starts_at, ends_at, timezone
     FROM becomuna_auth.workspace_calendar_entries($1, $2, $3, $4, $5)`,
    [input.operationId, input.startsAt, input.endsAt, input.limit, input.after],
  );
}

export function personalCalendarBusy(
  sql: Sql,
  input: {
    operationId?: string;
    personIds: readonly string[];
    startsAt: string;
    endsAt: string;
  },
) {
  return sql.query<{ person_id: string }>(
    `SELECT person_id
     FROM becomuna_auth.personal_calendar_busy($1, $2::uuid[], $3, $4)`,
    [input.operationId ?? null, input.personIds, input.startsAt, input.endsAt],
  );
}

export interface CalendarEventLinkRow {
  event_id: string;
  url: string | null;
  set_at: Date | null;
  can_edit: boolean;
}

export function calendarEventLink(sql: Sql, eventId: string) {
  return sql.query<CalendarEventLinkRow>(
    `SELECT event_id, url, set_at, can_edit
     FROM becomuna_auth.my_calendar_event_link($1)`,
    [eventId],
  );
}

export function setCalendarEventLink(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    eventId: string;
    url: string | null;
  },
) {
  return sql.query<{
    event_id: string;
    url: string | null;
    set_at: Date | null;
  }>(
    `SELECT event_id, url, set_at
     FROM becomuna_auth.set_my_calendar_event_link($1, $2, $3, $4)`,
    [input.sessionId, input.digest, input.eventId, input.url],
  );
}

export function changePersonalCalendarSeriesFrom(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    eventId: string;
    title: string;
    startsAt: string;
    endsAt: string;
  },
) {
  return sql.query<{ changed: number }>(
    `SELECT becomuna_auth.change_calendar_series_from(
       $1, $2, $3, false, $4, NULL, $5, $6) AS changed`,
    [
      input.sessionId,
      input.digest,
      input.eventId,
      input.title,
      input.startsAt,
      input.endsAt,
    ],
  );
}
