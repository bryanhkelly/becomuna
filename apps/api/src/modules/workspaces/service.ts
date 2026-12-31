import {
  type SessionPrincipal,
  requireOperationWorkspace,
  withCommandAttributionBoundary,
  withSessionPrincipal,
  withSessionSql,
  withWorkspacePrincipal,
} from '../../foundation/context.js';
import type { Database, Sql } from '../../foundation/database.js';
import {
  ApiError,
  requireVisibleResult as one,
} from '../../foundation/errors.js';
import { instant, pageOf, pageInput } from '../../foundation/http.js';
import {
  projectionCursor,
  readProjectionCursor,
} from '../../foundation/projection-page.js';
import {
  calendarFeedDigest,
  calendarFeedDocument,
  newCalendarFeedToken,
} from './calendar-feed.js';
import * as repository from './repository.js';

export function requirePersonalParticipation(
  principal: Pick<
    SessionPrincipal,
    'actorPersonId' | 'representedPersonId' | 'grantKind'
  >,
): void {
  if (
    principal.grantKind !== 'self' ||
    principal.actorPersonId !== principal.representedPersonId
  ) {
    throw new ApiError(
      403,
      'forbidden',
      'Restore your own account context to view personal participation.',
    );
  }
}

async function calendarGuests(sql: Sql, eventId: string) {
  const event = one((await repository.calendarGuestEvent(sql, eventId)).rows);
  if (!event.event_id) {
    throw new ApiError(404, 'not_found', 'The resource was not found.');
  }
  const rows = (await repository.calendarEventGuests(sql, eventId)).rows;
  return rows.map((row) => ({
    id: row.guest_id,
    email: row.email,
    responseState: row.response_state,
    respondedAt: row.responded_at ? instant(row.responded_at) : null,
    emailState: row.email_state,
  }));
}

function guestInvitationView(row: repository.GuestInvitationRow) {
  return {
    eventId: row.event_id,
    title: row.title,
    description: row.description,
    state: row.event_state,
    startsAt: instant(row.starts_at),
    endsAt: instant(row.ends_at),
    timezone: row.timezone,
    organizerName: row.organizer_name,
    organizationName: row.organization_name,
    locationName: row.location_name,
    meetingUrl: row.meeting_url,
    responseState: row.response_state,
    canRespond: row.can_respond,
  };
}

export function validatePersonalCalendarRange(start: string, end: string) {
  const from = Date.parse(start);
  const until = Date.parse(end);
  if (
    !Number.isFinite(from) ||
    !Number.isFinite(until) ||
    until <= from ||
    until - from > 93 * 24 * 60 * 60 * 1000
  ) {
    throw new ApiError(
      400,
      'invalid_request',
      'Choose a calendar range of up to 93 days.',
    );
  }
}

/** The reader's own day: 23 to 25 hours long, and near the present. */
export function validateWorkDay(start: string, end: string, now = Date.now()) {
  const hour = 60 * 60 * 1000;
  const from = Date.parse(start);
  const until = Date.parse(end);
  if (
    !(until - from >= 22 * hour && until - from <= 26 * hour) ||
    now < from - 47 * hour ||
    now > until + 47 * hour
  ) {
    throw new ApiError(
      400,
      'invalid_request',
      'Send when today starts and ends for the reader.',
    );
  }
}

export function validateWorkspaceCalendarRange(start: string, end: string) {
  const from = Date.parse(start);
  const until = Date.parse(end);
  if (
    !Number.isFinite(from) ||
    !Number.isFinite(until) ||
    until <= from ||
    until - from > 186 * 24 * 60 * 60 * 1000
  ) {
    throw new ApiError(
      400,
      'invalid_request',
      'Choose a calendar range of up to 186 days.',
    );
  }
}

export function validatePersonalCalendarEvent(
  start: string,
  end: string,
  options: { previousStart?: string; now?: number } = {},
) {
  const from = Date.parse(start);
  const until = Date.parse(end);
  if (
    !Number.isFinite(from) ||
    !Number.isFinite(until) ||
    until <= from ||
    until - from > 366 * 24 * 60 * 60 * 1000
  ) {
    throw new ApiError(
      400,
      'invalid_request',
      'Choose an end after the start, within 366 days.',
      { fields: { end: ['Choose an end after the start.'] } },
    );
  }
  const moved =
    options.previousStart === undefined ||
    Date.parse(options.previousStart) !== from;
  if (moved && from <= (options.now ?? Date.now())) {
    throw new ApiError(
      400,
      'invalid_request',
      'Choose a start that is still ahead.',
      { fields: { start: ['Choose a start that is still ahead.'] } },
    );
  }
}

/** The calendar relation an appointment is created with. */
export interface AppointmentRelation {
  kind: repository.CalendarRelationKind;
  id: string;
}

async function projectPersonalCalendarEvent(
  sql: Sql,
  row: repository.PersonalCalendarEventRow,
) {
  const related = (
    await repository.personalCalendarEventRelation(sql, row.event_id)
  ).rows[0];
  return {
    id: row.event_id,
    calendarId: row.calendar_id,
    title: row.title,
    state: row.event_state,
    organizationId: row.organization_id,
    organizationName: row.organization_name,
    operationId: row.operation_id,
    relatedTo: related
      ? { kind: related.kind, id: related.id, label: related.label }
      : null,
    startsAt: row.starts_at.toISOString(),
    endsAt: row.ends_at.toISOString(),
    timezone: row.timezone,
    organizerPersonId: row.organizer_person_id,
    participants: row.participants.map((participant) => ({
      ...participant,
      respondedAt: instant(participant.respondedAt),
    })),
  };
}

export function createWorkspaceService(database: Database) {
  return {
    personalParticipation(
      credential: string,
      query: { limit?: number; cursor?: string },
    ) {
      const { limit, fetchLimit, after } = pageInput(query);
      return withSessionPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          requirePersonalParticipation(principal);
          const rows = await repository.personalClassParticipation(
            sql,
            fetchLimit,
            after,
          );
          const page = pageOf(
            rows.rows,
            limit,
            (row) => row.class_enrollment_id,
          );
          return {
            items: page.items.map((row) => ({
              id: row.class_enrollment_id,
              kind: 'class' as const,
              classId: row.class_id,
              title: row.title,
              state: row.enrollment_state,
              creditMode: row.credit_mode,
              deliveryMode: row.delivery_mode,
              operationId: row.operation_id,
              deploymentId: row.deployment_id,
              startsAt: instant(row.starts_at),
              endsAt: instant(row.ends_at),
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },
    personalEvents(
      credential: string,
      query: { limit?: number; cursor?: string },
    ) {
      const { limit, fetchLimit, after } = pageInput(query);
      return withSessionPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          requirePersonalParticipation(principal);
          const rows = await repository.personalEvents(sql, fetchLimit, after);
          const page = pageOf(rows.rows, limit, (row) => row.registration_id);
          return {
            items: page.items.map((row) => ({
              id: row.registration_id,
              eventId: row.event_id,
              calendarEventId: row.calendar_event_id,
              title: row.title,
              registrationState: row.registration_state,
              eventState: row.event_state,
              organizationId: row.organization_id,
              organizationName: row.organization_name,
              operationId: row.operation_id,
              startsAt: row.starts_at.toISOString(),
              endsAt: row.ends_at.toISOString(),
              timezone: row.timezone,
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },
    personalCalendar(
      credential: string,
      query: {
        startsAt: string;
        endsAt: string;
        limit?: number;
        cursor?: string;
      },
    ) {
      validatePersonalCalendarRange(query.startsAt, query.endsAt);
      const { limit, fetchLimit, after } = pageInput(query);
      return withSessionPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          requirePersonalParticipation(principal);
          const rows = await repository.personalCalendar(
            sql,
            query.startsAt,
            query.endsAt,
            fetchLimit,
            after,
          );
          const page = pageOf(rows.rows, limit, (row) => row.event_id);
          const online = new Map(
            page.items.length
              ? (
                  await repository.personalCalendarOnlineMeetings(
                    sql,
                    principal.sessionId,
                    principal.digest,
                    page.items.map((row) => row.event_id),
                  )
                ).rows.map((row) => [row.event_id, row.kind] as const)
              : [],
          );
          return {
            items: page.items.map((row) => ({
              onlineMeeting: online.get(row.event_id) ?? null,
              id: row.event_id,
              sourceId: row.source_id,
              calendarId: row.calendar_id,
              title: row.title,
              source: row.source_kind,
              state: row.event_state,
              organizationId: row.organization_id,
              organizationName: row.organization_name,
              operationId: row.operation_id,
              startsAt: row.starts_at.toISOString(),
              endsAt: row.ends_at.toISOString(),
              timezone: row.timezone,
              organizerPersonId: row.organizer_person_id,
              participantId: row.participant_id,
              responseState: row.response_state,
              respondedAt: instant(row.responded_at),
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },
    personalCalendarEvent(credential: string, eventId: string) {
      return withSessionPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          requirePersonalParticipation(principal);
          const rows = await repository.personalCalendarEvent(sql, eventId);
          return projectPersonalCalendarEvent(sql, one(rows.rows));
        },
      );
    },
    createPersonalCalendarEvent(
      credential: string,
      eventId: string,
      body: {
        operationId?: string;
        relatedTo?: AppointmentRelation | null;
        title: string;
        startsAt: string;
        endsAt: string;
        timezone: string;
        inviteePersonIds: string[];
      },
    ) {
      validatePersonalCalendarEvent(body.startsAt, body.endsAt);
      return withSessionPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requirePersonalParticipation(principal);
          if (body.operationId)
            requireOperationWorkspace(principal, body.operationId);
          const rows = await repository.createPersonalCalendarEvent(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            eventId,
            ...body,
          });
          const created = one(rows.rows);
          if (body.relatedTo !== undefined)
            await repository.relatePersonalCalendarEvents(sql, {
              sessionId: principal.sessionId,
              digest: principal.digest,
              eventIds: [eventId],
              relatedTo: body.relatedTo,
            });
          return projectPersonalCalendarEvent(
            sql,
            one(
              (await repository.personalCalendarEvent(sql, created.event_id))
                .rows,
            ),
          );
        },
      );
    },
    personalCalendarRelations(credential: string, query: { query?: string }) {
      return withSessionPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          requirePersonalParticipation(principal);
          const rows = await repository.personalCalendarRelations(
            sql,
            query.query,
          );
          return {
            items: rows.rows.map((row) => ({
              kind: row.kind,
              id: row.id,
              label: row.label,
              organizationName: row.organization_name,
            })),
          };
        },
      );
    },
    searchPersonalCalendarInvitees(
      credential: string,
      query: { operationId?: string; query: string },
    ) {
      return withSessionPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          requirePersonalParticipation(principal);
          if (query.operationId)
            requireOperationWorkspace(principal, query.operationId);
          const rows = await repository.searchPersonalCalendarInvitees(
            sql,
            query,
          );
          return {
            items: rows.rows.map((row) => ({
              personId: row.person_id,
              displayName: row.display_name,
            })),
          };
        },
      );
    },
    changePersonalCalendarEvent(
      credential: string,
      eventId: string,
      body: {
        expectedStartsAt: string;
        expectedEndsAt: string;
        title: string;
        startsAt: string;
        endsAt: string;
      },
    ) {
      validatePersonalCalendarEvent(body.startsAt, body.endsAt, {
        previousStart: body.expectedStartsAt,
      });
      return withSessionPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requirePersonalParticipation(principal);
          const rows = await repository.changePersonalCalendarEvent(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            eventId,
            ...body,
          });
          return projectPersonalCalendarEvent(sql, one(rows.rows));
        },
      );
    },
    calendarGuests(credential: string, eventId: string) {
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql) => ({ items: await calendarGuests(sql, eventId) }),
      );
    },
    inviteCalendarGuest(credential: string, eventId: string, email: string) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const invited = one(
            (
              await repository.inviteCalendarGuest(sql, {
                sessionId: principal.sessionId,
                digest: principal.digest,
                eventId,
                email,
              })
            ).rows,
          );
          return {
            invitedPersonId: invited.invited_person_id,
            items: await calendarGuests(sql, eventId),
          };
        },
      );
    },
    removeCalendarGuest(credential: string, eventId: string, guestId: string) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          await repository.removeCalendarGuest(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            eventId,
            guestId,
          });
          return { items: await calendarGuests(sql, eventId) };
        },
      );
    },
    /** Public: the emailed token is the only authority. */
    guestInvitation(token: string) {
      return database.run({ readOnly: true }, async (sql) =>
        guestInvitationView(
          one((await repository.guestInvitation(sql, token)).rows),
        ),
      );
    },
    answerGuestInvitation(
      token: string,
      response: 'accepted' | 'declined' | 'tentative',
    ) {
      return database.run({ readOnly: false }, async (sql) => {
        await repository.answerGuestInvitation(sql, token, response);
        return guestInvitationView(
          one((await repository.guestInvitation(sql, token)).rows),
        );
      });
    },
    invitePersonalCalendarEventPerson(
      credential: string,
      eventId: string,
      personId: string,
    ) {
      return withSessionPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requirePersonalParticipation(principal);
          const rows = await repository.invitePersonalCalendarEventPerson(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            eventId,
            personId,
          });
          return projectPersonalCalendarEvent(sql, one(rows.rows));
        },
      );
    },
    removePersonalCalendarEventInvitee(
      credential: string,
      eventId: string,
      personId: string,
    ) {
      return withSessionPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requirePersonalParticipation(principal);
          const rows = await repository.removePersonalCalendarEventInvitee(
            sql,
            {
              sessionId: principal.sessionId,
              digest: principal.digest,
              eventId,
              personId,
            },
          );
          return projectPersonalCalendarEvent(sql, one(rows.rows));
        },
      );
    },
    cancelPersonalCalendarEvent(credential: string, eventId: string) {
      return withSessionPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requirePersonalParticipation(principal);
          const rows = await repository.cancelPersonalCalendarEvent(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            eventId,
          });
          return projectPersonalCalendarEvent(sql, one(rows.rows));
        },
      );
    },
    createPersonalCalendarSeries(
      credential: string,
      seriesId: string,
      body: {
        operationId?: string;
        relatedTo?: AppointmentRelation | null;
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
      validatePersonalCalendarEvent(body.startsAt, body.endsAt);
      return withSessionPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requirePersonalParticipation(principal);
          if (body.operationId)
            requireOperationWorkspace(principal, body.operationId);
          const rows = await repository.createPersonalCalendarSeries(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            seriesId,
            ...body,
          });
          if (body.relatedTo !== undefined)
            await repository.relatePersonalCalendarEvents(sql, {
              sessionId: principal.sessionId,
              digest: principal.digest,
              eventIds: rows.rows.map((row) => row.event_id),
              relatedTo: body.relatedTo,
            });
          return {
            seriesId,
            occurrences: rows.rows.map((row) => ({
              sequence: row.sequence,
              eventId: row.event_id,
              startsAt: row.starts_at.toISOString(),
              endsAt: row.ends_at.toISOString(),
            })),
          };
        },
      );
    },
    personalCalendarEventSeries(credential: string, eventId: string) {
      return withSessionPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          requirePersonalParticipation(principal);
          const rows = await repository.personalCalendarEventSeries(
            sql,
            eventId,
          );
          const row = one(rows.rows);
          return {
            seriesId: row.series_id,
            frequency: row.frequency,
            interval: row.interval_count,
            count: row.occurrence_count,
            sequence: row.sequence,
            scheduledFollowing: row.scheduled_following,
          };
        },
      );
    },
    changePersonalCalendarSeriesFrom(
      credential: string,
      eventId: string,
      body: { title: string; startsAt: string; endsAt: string },
    ) {
      return withSessionPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requirePersonalParticipation(principal);
          const current = one(
            (await repository.personalCalendarEvent(sql, eventId)).rows,
          );
          validatePersonalCalendarEvent(body.startsAt, body.endsAt, {
            previousStart: current.starts_at.toISOString(),
          });
          const rows = await repository.changePersonalCalendarSeriesFrom(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            eventId,
            ...body,
          });
          return { changed: one(rows.rows).changed };
        },
      );
    },
    cancelPersonalCalendarSeriesFrom(credential: string, eventId: string) {
      return withSessionPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requirePersonalParticipation(principal);
          const rows = await repository.cancelPersonalCalendarSeriesFrom(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            eventId,
          });
          return { cancelled: one(rows.rows).cancelled };
        },
      );
    },
    /** What is waiting for the signed-in person, in the selected workspace. */
    workItems(
      credential: string,
      query: {
        operationId?: string;
        kind?: string;
        today: string;
        startsAt: string;
        endsAt: string;
        limit?: number;
        cursor?: string;
      },
    ) {
      validateWorkDay(query.startsAt, query.endsAt);
      const scope = `work-items:${query.kind ?? ''}`;
      const after = readProjectionCursor(query.cursor, scope, [
        'boolean',
        'time',
        'key',
      ]);
      const { limit, fetchLimit } = pageInput(
        query.limit ? { limit: query.limit } : {},
      );
      return withSessionPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          requirePersonalParticipation(principal);
          if (query.operationId)
            requireOperationWorkspace(principal, query.operationId);
          const found = one(
            (
              await repository.workItems(sql, {
                sessionId: principal.sessionId,
                digest: principal.digest,
                operationId:
                  query.operationId ?? principal.workspace.operationId,
                siteOnly: principal.workspace.siteScoped,
                today: query.today,
                startsAt: query.startsAt,
                endsAt: query.endsAt,
                kind: query.kind ?? null,
                limit: fetchLimit,
                after,
              })
            ).rows,
          );
          const page = found.items.slice(0, limit);
          const last = page.at(-1);
          const sum = (urgency: 'overdue' | 'today' | 'upcoming' | 'waiting') =>
            found.counts.reduce((total, item) => total + item[urgency], 0);
          return {
            // The response contract leaves out `dated` and `at`.
            items: page.map((item) => ({
              ...item,
              dueAt: instant(item.dueAt),
              since: instant(item.since),
            })),
            counts: {
              overdue: sum('overdue'),
              today: sum('today'),
              upcoming: sum('upcoming'),
              waiting: sum('waiting'),
            },
            kinds: found.counts,
            nextCursor:
              found.items.length > limit && last
                ? projectionCursor(scope, [last.dated, last.at, last.key])
                : null,
          };
        },
      );
    },
    personalCalendarBusy(
      credential: string,
      query: {
        operationId?: string;
        personIds: string;
        startsAt: string;
        endsAt: string;
      },
    ) {
      const personIds = [...new Set(query.personIds.split(','))];
      const from = Date.parse(query.startsAt);
      const until = Date.parse(query.endsAt);
      if (
        !Number.isFinite(from) ||
        !Number.isFinite(until) ||
        until <= from ||
        until - from > 24 * 60 * 60 * 1000
      ) {
        throw new ApiError(
          400,
          'invalid_request',
          'Choose a time of up to 24 hours.',
        );
      }
      return withSessionPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          requirePersonalParticipation(principal);
          if (query.operationId)
            requireOperationWorkspace(principal, query.operationId);
          const rows = await repository.personalCalendarBusy(sql, {
            ...query,
            personIds,
          });
          return { busyPersonIds: rows.rows.map((row) => row.person_id) };
        },
      );
    },
    calendarEventLink(credential: string, eventId: string) {
      return withSessionPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          requirePersonalParticipation(principal);
          const row = one(
            (await repository.calendarEventLink(sql, eventId)).rows,
          );
          return {
            eventId: row.event_id,
            url: row.url,
            setAt: row.set_at ? row.set_at.toISOString() : null,
            canEdit: row.can_edit,
          };
        },
      );
    },
    setCalendarEventLink(
      credential: string,
      eventId: string,
      body: { url: string | null },
    ) {
      return withSessionPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requirePersonalParticipation(principal);
          const row = one(
            (
              await repository.setCalendarEventLink(sql, {
                sessionId: principal.sessionId,
                digest: principal.digest,
                eventId,
                url: body.url,
              })
            ).rows,
          );
          return {
            eventId: row.event_id,
            url: row.url,
            setAt: row.set_at ? row.set_at.toISOString() : null,
            canEdit: true,
          };
        },
      );
    },
    workspaceCalendar(
      credential: string,
      query: {
        operationId: string;
        startsAt: string;
        endsAt: string;
        limit?: number;
        cursor?: string;
      },
    ) {
      validateWorkspaceCalendarRange(query.startsAt, query.endsAt);
      const { limit, fetchLimit, after } = pageInput(query);
      return withWorkspacePrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          requireOperationWorkspace(principal, query.operationId);
          const rows = await repository.workspaceCalendar(sql, {
            operationId: query.operationId,
            startsAt: query.startsAt,
            endsAt: query.endsAt,
            limit: fetchLimit,
            after,
          });
          const page = pageOf(rows.rows, limit, (row) => row.row_key);
          return {
            items: page.items.map((row) => ({
              id: row.row_key,
              recordId: row.record_id,
              eventId: row.event_id,
              source: row.source_kind,
              classId: row.class_id,
              deliveryMode: row.delivery_mode,
              title: row.title,
              state: row.record_state,
              startsAt: row.starts_at.toISOString(),
              endsAt: row.ends_at.toISOString(),
              timezone: row.timezone,
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },
    respondPersonalCalendarInvitation(
      credential: string,
      eventId: string,
      response: 'accepted' | 'declined' | 'tentative',
    ) {
      return withSessionPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requirePersonalParticipation(principal);
          const rows = await repository.respondPersonalCalendarInvitation(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            eventId,
            response,
          });
          return projectPersonalCalendarEvent(sql, one(rows.rows));
        },
      );
    },
    myCalendarFeed(credential: string) {
      return withSessionPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          requirePersonalParticipation(principal);
          const row = (await repository.myCalendarFeed(sql)).rows[0];
          return {
            active: Boolean(row),
            createdAt: row ? row.created_at.toISOString() : null,
          };
        },
      );
    },
    replaceMyCalendarFeed(credential: string) {
      const secret = newCalendarFeedToken();
      return withSessionPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requirePersonalParticipation(principal);
          const row = one(
            (
              await repository.replaceMyCalendarFeed(sql, {
                sessionId: principal.sessionId,
                digest: principal.digest,
                tokenSha256: secret.sha256,
              })
            ).rows,
          );
          return {
            createdAt: row.created_at.toISOString(),
            path: `/api/v1/public/calendar-feeds/${secret.token}.ics`,
          };
        },
      );
    },
    revokeMyCalendarFeed(credential: string) {
      return withSessionPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requirePersonalParticipation(principal);
          await repository.revokeMyCalendarFeed(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
          });
          return { active: false, createdAt: null };
        },
      );
    },
    /** Anonymous subscription read; the secret token is the only credential. */
    calendarFeed(token: string) {
      const digest = calendarFeedDigest(token.replace(/\.ics$/, ''));
      return database.run({ readOnly: true }, async (sql) => {
        const rows = (await repository.calendarFeedEvents(sql, digest)).rows;
        return calendarFeedDocument(
          rows.map((row) => ({
            id: row.event_id,
            title: row.title,
            sourceKind: row.source_kind,
            state: row.event_state,
            organizationName: row.organization_name,
            startsAt: row.starts_at,
            endsAt: row.ends_at,
          })),
          new Date(),
        );
      });
    },
    workspace(credential: string, operationId?: string) {
      return withWorkspacePrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          if (operationId) {
            requireOperationWorkspace(principal, operationId);
          }
          const rows = await repository.workspaceItems(
            sql,
            operationId ?? null,
          );
          const sections = new Map<
            string,
            Array<{
              id: string;
              title: string;
              state: string;
              effectiveAt: string | null;
              details: Record<string, unknown>;
            }>
          >();
          for (const row of rows.rows) {
            const section = sections.get(row.section) ?? [];
            section.push({
              id: row.item_id,
              title: row.title,
              state: row.state,
              effectiveAt: instant(row.effective_at),
              details: row.details,
            });
            sections.set(row.section, section);
          }
          return {
            actorPersonId: principal.actorPersonId,
            organizationId: principal.workspace.organizationId,
            operationId:
              operationId ?? principal.workspace.operationId ?? undefined,
            roles: principal.workspace.roles,
            capabilities: principal.workspace.capabilities,
            sections: Object.fromEntries(sections),
          };
        },
      );
    },
    highlights(credential: string) {
      return withSessionSql(database, credential, true, async (sql) => {
        const rows = await repository.dashboardHighlights(sql);
        return {
          items: rows.rows.map((row) => ({
            id: row.highlight_id,
            title: row.title,
            link: row.link,
            mediaRef: row.media_ref,
            position: row.position,
            effectiveFrom: instant(row.effective_from),
            effectiveTo: instant(row.effective_to),
          })),
        };
      });
    },
  };
}
