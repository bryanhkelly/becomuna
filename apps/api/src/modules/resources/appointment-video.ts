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
import type { NativeLiveKitBinding } from './native-livekit-account.js';
import {
  prepareNativeMeetingJoin,
  type NativeLiveKitAccountResolver,
} from './native-meeting-join.js';
import * as repository from './repository.js';

/**
 * Becomuna-hosted video for a person's appointment (migration 0171). The
 * owner adds, removes and presents; invitees who have not declined join.
 * The room is hosted on the account of the organization the owner's
 * calendar belongs to and counts toward its usage. The database decides who
 * may do what; anyone else gets 404.
 */
export function createAppointmentVideoService(
  database: Database,
  binding: NativeLiveKitBinding | undefined,
  resolveAccount: NativeLiveKitAccountResolver = () =>
    Promise.resolve(undefined),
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
      await repository.appointmentMeetingState(sql, eventCommand, eventId)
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
        };
      });
    },

    add(credential: string, eventId: string) {
      return command(credential, async (sql, eventCommand) => {
        const status = await readStatus(sql, eventCommand, eventId);
        if (!configuredFor(status.organization_id)) {
          throw new ApiError(
            503,
            'unavailable',
            'Online video is not available for this organization.',
          );
        }
        const result = await repository.provisionAppointmentNativeMeeting(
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
        const result = await repository.detachAppointmentNativeMeeting(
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
          'appointment-video-join',
          actorPersonId,
          eventId,
          idempotencyKey,
        ]);
        const result = await repository.authorizeAppointmentMeetingJoin(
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
  };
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
const appointment = record({ eventId: uuidSchema });
const changeSchema = record({
  eventId: uuidSchema,
  associationId: uuidSchema,
});

/** Appointment video routes. Every route is registered; without the
 * hosting binding, adding and joining answer 503. */
export function registerAppointmentVideoRoutes(
  app: FastifyInstance,
  database: Database,
  binding: NativeLiveKitBinding | undefined,
  resolveAccount: NativeLiveKitAccountResolver | undefined,
): void {
  const service = createAppointmentVideoService(
    database,
    binding,
    resolveAccount,
  );

  app.get<{ Params: { eventId: string } }>(
    '/api/v1/me/calendar/appointments/:eventId/video',
    {
      schema: {
        operationId: 'getAppointmentVideo',
        tags,
        security,
        params: appointment,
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
    '/api/v1/me/calendar/appointments/:eventId/video',
    {
      schema: {
        operationId: 'addAppointmentVideo',
        tags,
        security,
        params: appointment,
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
    '/api/v1/me/calendar/appointments/:eventId/video/removal',
    {
      schema: {
        operationId: 'removeAppointmentVideo',
        tags,
        security,
        params: appointment,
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
    '/api/v1/me/calendar/appointments/:eventId/video/join',
    {
      schema: {
        operationId: 'joinAppointmentVideo',
        tags,
        security,
        params: appointment,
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
}
