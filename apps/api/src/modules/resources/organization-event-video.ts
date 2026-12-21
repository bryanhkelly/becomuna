import type { FastifyInstance } from 'fastify';
import { withCommandAttributionBoundary } from '../../foundation/context.js';
import type { Database, Sql } from '../../foundation/database.js';
import { ApiError, requireSingleMutationRow } from '../../foundation/errors.js';
import {
  errorSchema,
  idempotencyKeySchema,
  uuidSchema,
} from '../../foundation/http.js';
import {
  bearerCredential,
  deterministicId,
} from '../../foundation/identity.js';
import {
  createLiveKitRoomService,
  type LiveKitRoomService,
} from '../../foundation/livekit-room-service.js';
import type { NativeLiveKitBinding } from './native-livekit-account.js';
import {
  prepareNativeMeetingJoin,
  type NativeLiveKitAccountResolver,
} from './native-meeting-join.js';
import * as repository from './repository.js';

/**
 * Becomuna-hosted video for organization events (migrations 0164 and 0169).
 * Every command takes the calendar event id. Organizers add, remove and
 * present, require admission, admit, deny or remove people, make speakers,
 * mute, see who joined and record attendance. Invitees, registered people
 * and, for a members event, people of the organization join a published
 * event. Like the event's meeting link, it needs the person's own context
 * but no workspace selection, because invitees reach it from their own
 * calendar. The database decides who may do what; an unrelated person gets
 * 404.
 */
export function createOrganizationEventVideoService(
  database: Database,
  binding: NativeLiveKitBinding | undefined,
  resolveAccount: NativeLiveKitAccountResolver = () =>
    Promise.resolve(undefined),
  roomService: LiveKitRoomService | undefined = binding
    ? createLiveKitRoomService(binding.configuration)
    : undefined,
) {
  const configuredFor = (organizationId: string) =>
    binding?.ownerOrganizationId === organizationId.toLowerCase();

  function command<T>(
    credential: string,
    work: (
      sql: Sql,
      command: repository.EventCommand,
      actorPersonId: string,
    ) => Promise<T>,
  ) {
    // The status read calls the volatile eligibility resolver, so every
    // call runs in a read-write transaction, as for Class Sessions.
    return withCommandAttributionBoundary(
      database,
      credential,
      false,
      (sql, principal) =>
        work(
          sql,
          { sessionId: principal.sessionId, digest: principal.digest },
          principal.actorPersonId,
        ),
    );
  }

  async function readStatus(
    sql: Sql,
    eventCommand: repository.EventCommand,
    eventId: string,
  ) {
    const row = (
      await repository.organizationEventMeetingState(sql, eventCommand, eventId)
    ).rows[0];
    if (!row) {
      throw new ApiError(404, 'not_found', 'The resource was not found.');
    }
    return row;
  }

  return {
    status(credential: string, eventId: string) {
      return command(credential, async (sql, eventCommand) => {
        const row = await readStatus(sql, eventCommand, eventId);
        return {
          eventId,
          meetingKind: row.meeting_kind,
          canJoin: row.can_join,
          canManage: row.can_manage,
          nativeAvailable:
            row.native_available && configuredFor(row.organization_id),
          startsAt: new Date(row.starts_at).toISOString(),
          endsAt: new Date(row.ends_at).toISOString(),
          admissionRequired: row.admission_required,
          admission: row.admission,
          participation: row.participation,
        };
      });
    },

    add(credential: string, eventId: string) {
      return command(credential, async (sql, eventCommand) => {
        // The status read conceals the event from unrelated people and names
        // its organization; the provisioning command decides the rest.
        const status = await readStatus(sql, eventCommand, eventId);
        if (!configuredFor(status.organization_id)) {
          throw new ApiError(
            503,
            'unavailable',
            'Online video is not available for this organization.',
          );
        }
        const result = await repository.provisionOrganizationEventNativeMeeting(
          sql,
          eventCommand,
          eventId,
        );
        const { id: associationId } = requireSingleMutationRow(result.rows);
        return { eventId, associationId };
      });
    },

    remove(credential: string, eventId: string) {
      return command(credential, async (sql, eventCommand) => {
        const result = await repository.detachOrganizationEventNativeMeeting(
          sql,
          eventCommand,
          eventId,
        );
        const { id: associationId } = requireSingleMutationRow(result.rows);
        return { eventId, associationId };
      });
    },

    join(credential: string, eventId: string, idempotencyKey: string) {
      return command(credential, async (sql, eventCommand, actorPersonId) => {
        const requestId = deterministicId([
          'native-event-meeting-join',
          actorPersonId,
          eventId,
          idempotencyKey,
        ]);
        const result = await repository.authorizeOrganizationEventMeetingJoin(
          sql,
          eventCommand,
          eventId,
          requestId,
        );
        // An unavailable provider or a reached usage cap aborts the
        // transaction rather than commit a connection for a credential that
        // was never issued.
        const row = requireSingleMutationRow(result.rows);
        await repository.requireNativeMediaUsageAvailable(
          sql,
          eventCommand,
          row.connection_id,
        );
        return prepareNativeMeetingJoin(row, actorPersonId, resolveAccount);
      });
    },

    requestAdmission(credential: string, eventId: string) {
      return command(credential, async (sql, eventCommand) => {
        const result =
          await repository.requestOrganizationEventMeetingAdmission(
            sql,
            eventCommand,
            eventId,
          );
        const { admission } = requireSingleMutationRow(result.rows);
        return { eventId, admission };
      });
    },

    setAdmission(credential: string, eventId: string, required: boolean) {
      return command(credential, async (sql, eventCommand) => {
        const result = await repository.setOrganizationEventMeetingAdmission(
          sql,
          eventCommand,
          eventId,
          required,
        );
        const row = requireSingleMutationRow(result.rows);
        return { eventId, admissionRequired: row.admission_required };
      });
    },

    participants(credential: string, eventId: string) {
      return command(credential, async (sql, eventCommand) => {
        const result = await repository.organizationEventMeetingParticipants(
          sql,
          eventCommand,
          eventId,
        );
        return {
          eventId,
          items: result.rows.map((row) => ({
            personId: row.person_id,
            displayName: row.display_name,
            invited: row.invited,
            registrationId: row.registration_id,
            registrationState: row.registration_state,
            admission: row.admission,
            presenter: row.presenter,
            firstJoinedAt: iso(row.first_joined_at),
            lastSeenAt: iso(row.last_seen_at),
            connected: row.connected,
            connectedSeconds: row.connected_seconds,
          })),
        };
      });
    },

    decide(
      credential: string,
      eventId: string,
      personId: string,
      state: 'admitted' | 'denied' | 'removed',
      presenter: boolean,
    ) {
      return command(credential, async (sql, eventCommand) => {
        const result = await repository.decideOrganizationEventMeetingAdmission(
          sql,
          eventCommand,
          eventId,
          personId,
          state,
          presenter,
        );
        const row = requireSingleMutationRow(result.rows);
        return {
          eventId,
          personId: row.person_id,
          state: row.state,
          presenter: row.presenter,
          revokedConnections: row.revoked_connections,
        };
      });
    },

    mute(credential: string, eventId: string, personId: string) {
      return command(credential, async (sql, eventCommand) => {
        const targets = (
          await repository.organizationEventMeetingParticipantTarget(
            sql,
            eventCommand,
            eventId,
            personId,
          )
        ).rows;
        if (!roomService) {
          throw new ApiError(
            503,
            'unavailable',
            'Online video is not available for this organization.',
          );
        }
        let mutedTracks = 0;
        for (const target of targets) {
          mutedTracks += await roomService.muteParticipant(
            target.provider_room_name,
            target.provider_identity,
          );
        }
        return { eventId, personId, mutedTracks };
      });
    },

    recordAttendance(
      credential: string,
      eventId: string,
      registrationId: string,
      state: 'registered' | 'attended' | 'no_show',
    ) {
      return command(credential, async (sql, eventCommand) => {
        const result = await repository.recordOrganizationEventAttendance(
          sql,
          eventCommand,
          eventId,
          registrationId,
          state,
        );
        const row = requireSingleMutationRow(result.rows);
        return { eventId, registrationId, state: row.state };
      });
    },
  };
}

function iso(value: Date | null) {
  return value ? new Date(value).toISOString() : null;
}

const record = (properties: Record<string, object>) => ({
  type: 'object',
  additionalProperties: false,
  required: Object.keys(properties),
  properties,
});
const security = [{ bearerAuth: [] }];
const tags = ['Resources'];
const errors = {
  400: errorSchema,
  401: errorSchema,
  403: errorSchema,
  404: errorSchema,
  409: errorSchema,
  422: errorSchema,
  503: errorSchema,
};
const event = record({ eventId: uuidSchema });
const eventPerson = record({ eventId: uuidSchema, personId: uuidSchema });
const admissionSchema = {
  type: 'string',
  enum: ['none', 'waiting', 'admitted', 'denied', 'removed'],
};
const nullable = (schema: Record<string, unknown>) => ({
  ...schema,
  nullable: true,
});
const changeSchema = record({
  eventId: uuidSchema,
  associationId: uuidSchema,
});

/** Organization event video routes. Every route is registered; without the
 * hosting binding, adding and joining answer 503. */
export function registerOrganizationEventVideoRoutes(
  app: FastifyInstance,
  database: Database,
  binding: NativeLiveKitBinding | undefined,
  resolveAccount: NativeLiveKitAccountResolver | undefined,
): void {
  const service = createOrganizationEventVideoService(
    database,
    binding,
    resolveAccount,
  );

  app.get<{ Params: { eventId: string } }>(
    '/api/v1/me/calendar/events/:eventId/video',
    {
      schema: {
        operationId: 'getEventVideo',
        tags,
        security,
        params: event,
        response: {
          200: record({
            eventId: uuidSchema,
            meetingKind: {
              type: 'string',
              enum: ['none', 'external', 'native'],
            },
            canJoin: { type: 'boolean' },
            canManage: { type: 'boolean' },
            nativeAvailable: { type: 'boolean' },
            startsAt: { type: 'string', format: 'date-time' },
            endsAt: { type: 'string', format: 'date-time' },
            admissionRequired: { type: 'boolean' },
            admission: admissionSchema,
            participation: {
              type: 'string',
              enum: ['presenter', 'participant'],
            },
          }),
          ...errors,
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      return service.status(
        bearerCredential(request.headers.authorization),
        request.params.eventId,
      );
    },
  );

  app.post<{ Params: { eventId: string } }>(
    '/api/v1/me/calendar/events/:eventId/video',
    {
      schema: {
        operationId: 'addEventVideo',
        tags,
        security,
        params: event,
        response: { 200: changeSchema, ...errors },
      },
    },
    async (request) =>
      service.add(
        bearerCredential(request.headers.authorization),
        request.params.eventId,
      ),
  );

  app.post<{ Params: { eventId: string } }>(
    '/api/v1/me/calendar/events/:eventId/video/removal',
    {
      schema: {
        operationId: 'removeEventVideo',
        tags,
        security,
        params: event,
        response: { 200: changeSchema, ...errors },
      },
    },
    async (request) =>
      service.remove(
        bearerCredential(request.headers.authorization),
        request.params.eventId,
      ),
  );

  app.post<{
    Params: { eventId: string };
    Body: { idempotencyKey: string };
  }>(
    '/api/v1/me/calendar/events/:eventId/video/join',
    {
      schema: {
        operationId: 'joinEventVideo',
        tags,
        security,
        params: event,
        body: record({ idempotencyKey: idempotencyKeySchema }),
        response: {
          200: record({
            connectionId: uuidSchema,
            participation: {
              type: 'string',
              enum: ['viewer', 'participant', 'presenter'],
            },
            serverUrl: { type: 'string' },
            participantToken: { type: 'string' },
            expiresAt: { type: 'string', format: 'date-time' },
          }),
          ...errors,
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      reply.header('Referrer-Policy', 'no-referrer');
      return service.join(
        bearerCredential(request.headers.authorization),
        request.params.eventId,
        request.body.idempotencyKey,
      );
    },
  );

  app.post<{ Params: { eventId: string } }>(
    '/api/v1/me/calendar/events/:eventId/video/admission',
    {
      schema: {
        operationId: 'requestEventVideoAdmission',
        tags,
        security,
        params: event,
        response: {
          200: record({ eventId: uuidSchema, admission: admissionSchema }),
          ...errors,
        },
      },
    },
    async (request) =>
      service.requestAdmission(
        bearerCredential(request.headers.authorization),
        request.params.eventId,
      ),
  );

  app.put<{
    Params: { eventId: string };
    Body: { admissionRequired: boolean };
  }>(
    '/api/v1/me/calendar/events/:eventId/video/settings',
    {
      schema: {
        operationId: 'setEventVideoSettings',
        tags,
        security,
        params: event,
        body: record({ admissionRequired: { type: 'boolean' } }),
        response: {
          200: record({
            eventId: uuidSchema,
            admissionRequired: { type: 'boolean' },
          }),
          ...errors,
        },
      },
    },
    async (request) =>
      service.setAdmission(
        bearerCredential(request.headers.authorization),
        request.params.eventId,
        request.body.admissionRequired,
      ),
  );

  app.get<{ Params: { eventId: string } }>(
    '/api/v1/me/calendar/events/:eventId/video/participants',
    {
      schema: {
        operationId: 'listEventVideoParticipants',
        tags,
        security,
        params: event,
        response: {
          200: record({
            eventId: uuidSchema,
            items: {
              type: 'array',
              items: record({
                personId: uuidSchema,
                displayName: { type: 'string' },
                invited: { type: 'boolean' },
                registrationId: nullable(uuidSchema),
                registrationState: nullable({
                  type: 'string',
                  enum: ['registered', 'attended', 'cancelled', 'no_show'],
                }),
                admission: nullable({
                  type: 'string',
                  enum: ['waiting', 'admitted', 'denied', 'removed'],
                }),
                presenter: { type: 'boolean' },
                firstJoinedAt: nullable({
                  type: 'string',
                  format: 'date-time',
                }),
                lastSeenAt: nullable({ type: 'string', format: 'date-time' }),
                connected: { type: 'boolean' },
                connectedSeconds: { type: 'integer', minimum: 0 },
              }),
            },
          }),
          ...errors,
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      return service.participants(
        bearerCredential(request.headers.authorization),
        request.params.eventId,
      );
    },
  );

  app.post<{
    Params: { eventId: string; personId: string };
    Body: { state: 'admitted' | 'denied' | 'removed'; presenter: boolean };
  }>(
    '/api/v1/me/calendar/events/:eventId/video/participants/:personId/decision',
    {
      schema: {
        operationId: 'decideEventVideoParticipant',
        tags,
        security,
        params: eventPerson,
        body: record({
          state: { type: 'string', enum: ['admitted', 'denied', 'removed'] },
          presenter: { type: 'boolean' },
        }),
        response: {
          200: record({
            eventId: uuidSchema,
            personId: uuidSchema,
            state: { type: 'string', enum: ['admitted', 'denied', 'removed'] },
            presenter: { type: 'boolean' },
            revokedConnections: { type: 'integer', minimum: 0 },
          }),
          ...errors,
        },
      },
    },
    async (request) =>
      service.decide(
        bearerCredential(request.headers.authorization),
        request.params.eventId,
        request.params.personId,
        request.body.state,
        request.body.presenter,
      ),
  );

  app.post<{ Params: { eventId: string; personId: string } }>(
    '/api/v1/me/calendar/events/:eventId/video/participants/:personId/mute',
    {
      schema: {
        operationId: 'muteEventVideoParticipant',
        tags,
        security,
        params: eventPerson,
        response: {
          200: record({
            eventId: uuidSchema,
            personId: uuidSchema,
            mutedTracks: { type: 'integer', minimum: 0 },
          }),
          ...errors,
        },
      },
    },
    async (request) =>
      service.mute(
        bearerCredential(request.headers.authorization),
        request.params.eventId,
        request.params.personId,
      ),
  );

  app.post<{
    Params: { eventId: string };
    Body: {
      registrationId: string;
      state: 'registered' | 'attended' | 'no_show';
    };
  }>(
    '/api/v1/me/calendar/events/:eventId/video/attendance',
    {
      schema: {
        operationId: 'recordEventAttendance',
        tags,
        security,
        params: event,
        body: record({
          registrationId: uuidSchema,
          state: {
            type: 'string',
            enum: ['registered', 'attended', 'no_show'],
          },
        }),
        response: {
          200: record({
            eventId: uuidSchema,
            registrationId: uuidSchema,
            state: {
              type: 'string',
              enum: ['registered', 'attended', 'no_show'],
            },
          }),
          ...errors,
        },
      },
    },
    async (request) =>
      service.recordAttendance(
        bearerCredential(request.headers.authorization),
        request.params.eventId,
        request.body.registrationId,
        request.body.state,
      ),
  );
}
